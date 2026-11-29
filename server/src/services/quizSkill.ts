import { ApiError } from '../errors/apiError.js';
import type { AuthenticatedUser } from '../security/auth.js';
import type { GenerateQuizInput, SubmitQuizInput } from '../schemas/quizSchemas.js';
import { retrieveMaterialContext, type RetrievedMaterialContext, type SourceReference } from './materialRetrievalService.js';
import { getLlmProvider } from './llmProvider.js';
import { env } from '../config/env.js';

type Difficulty = 'easy' | 'medium' | 'hard';
type DbRow = Record<string, any>;

function dbHeaders(token: string) { return { apikey: env.supabaseAnonKey!, authorization: `Bearer ${token}`, 'content-type': 'application/json' }; }
async function db<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  if (!env.supabaseUrl || !env.supabaseAnonKey) throw new ApiError(503, 'DATABASE_NOT_CONFIGURED', 'Supabase database is not configured.');
  let response: Response;
  try { response = await fetch(`${env.supabaseUrl.replace(/\/$/, '')}${path}`, { ...init, headers: { ...dbHeaders(token), ...(init.headers ?? {}) } }); }
  catch { throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'Supabase database service is unavailable.'); }
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(502, 'DATABASE_REQUEST_FAILED', body?.message || 'The quiz operation could not be completed.', body);
  return body as T;
}

function nextDifficulty(difficulty: Difficulty, score: number): Difficulty {
  if (score >= 0.8) return difficulty === 'easy' ? 'medium' : 'hard';
  if (score < 0.5) return difficulty === 'hard' ? 'medium' : 'easy';
  return difficulty;
}

function questionFrom(source: SourceReference, index: number, difficulty: Difficulty) {
  const answer = source.excerpt.split(/[.!?]/)[0].trim() || source.excerpt;
  const distractors = ['This information is not addressed in the material.', 'The material gives a different explanation.', 'No conclusion can be drawn from the provided material.'];
  return { question_text: `According to the material, which statement best matches the selected topic?`, options: [answer, ...distractors].slice(0, 4), correct_answer: answer, explanation: `This answer is supported by the referenced passage: ${source.excerpt}`, difficulty, material_id: source.materialId, material_version_hash: source.materialVersionHash, source_references: [source], order: index };
}

async function generateGroundedQuestions(
  input: GenerateQuizInput,
  difficulty: Difficulty,
  context: RetrievedMaterialContext[],
  sources: SourceReference[],
) {
  try {
    const prompt = `Generate ${input.questionCount} multiple-choice quiz questions strictly grounded in the provided STUDY MATERIAL about "${input.topic}" (${input.subject}, difficulty: ${difficulty}).
Return ONLY a valid JSON array (no markdown fences) where each item has:
- "question": string (specific question based on the material)
- "options": string[] (4 distinct, plausible options)
- "correctAnswer": string (must exactly match one of the 4 options)
- "explanation": string (brief grounded explanation citing the material)`;

    const generated = await getLlmProvider().generate({
      query: prompt,
      format: 'strict JSON array of multiple choice questions',
      context,
    });

    const cleaned = generated.content
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed) && parsed.length > 0) {
      const mapped = parsed
        .slice(0, input.questionCount)
        .map((q: any, index: number) => {
          const source = sources[index % sources.length];
          const options = Array.isArray(q?.options)
            ? q.options.map((o: any) => String(o).trim()).filter(Boolean).slice(0, 4)
            : [];
          const correct = String(q?.correctAnswer ?? options[0] ?? '').trim();
          if (!q?.question || options.length < 2 || !correct) return null;
          if (!options.includes(correct)) options[0] = correct;
          return {
            question_text: String(q.question).trim(),
            options,
            correct_answer: correct,
            explanation: String(q.explanation || `Grounded in ${source.title}: ${source.excerpt}`).trim(),
            difficulty,
            material_id: source.materialId,
            material_version_hash: source.materialVersionHash,
            source_references: [source],
            order: index,
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);
      if (mapped.length > 0) return mapped;
    }
  } catch {
    // Fall back to deterministic passage-based questions if LLM fails or returns invalid JSON
  }

  return Array.from({ length: input.questionCount }, (_, index) =>
    questionFrom(sources[index % sources.length], index, difficulty),
  );
}

export async function generateQuiz(input: GenerateQuizInput, user: AuthenticatedUser, token: string) {
  const context = await retrieveMaterialContext({ query: `${input.subject} ${input.topic}`, materialIds: input.materialIds }, user, token);
  const sources = context.flatMap((item) => item.passages);
  if (!sources.length) throw new ApiError(422, 'RELEVANT_MATERIAL_REQUIRED', 'Relevant ready material is required to generate a quiz.');
  const difficulty = input.difficulty ?? 'medium';
  const questions = await generateGroundedQuestions(input, difficulty, context, sources);
  const sessions = await db<DbRow[]>('/rest/v1/quiz_sessions', token, { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify({ user_id: user.id, subject: input.subject, topic: input.topic, difficulty, question_count: questions.length, material_ids: input.materialIds, material_version_hashes: context.map((item) => item.materialVersionHash) }) });
  const session = sessions[0];
  if (!session?.id) throw new ApiError(502, 'QUIZ_PERSIST_FAILED', 'The quiz session could not be saved.');
  const rows = await db<DbRow[]>('/rest/v1/quiz_questions', token, { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify(questions.map(({ order, ...question }) => ({ ...question, options: question.options, quiz_id: session.id, user_id: user.id }))) });
  return { quizId: session.id, subject: input.subject, topic: input.topic, difficulty, questions: rows.map((row) => ({ id: row.id, question: row.question_text, options: row.options, difficulty: row.difficulty })), sourceReferences: sources, status: 'active' as const };
}

export async function submitQuiz(input: SubmitQuizInput, user: AuthenticatedUser, token: string) {
  const questions = await db<DbRow[]>(`/rest/v1/quiz_questions?quiz_id=eq.${encodeURIComponent(input.quizId)}&user_id=eq.${encodeURIComponent(user.id)}&select=*`, token);
  if (!questions.length) throw new ApiError(404, 'QUIZ_NOT_FOUND', 'The quiz could not be found.');
  const answers = input.answers.map((answer) => { const question = questions.find((item) => item.id === answer.questionId); if (!question) throw new ApiError(400, 'INVALID_QUESTION', 'One or more answers do not belong to this quiz.'); return { quiz_id: input.quizId, question_id: question.id, user_id: user.id, answer: answer.answer, is_correct: answer.answer === question.correct_answer }; });
  await db('/rest/v1/quiz_answers?on_conflict=quiz_id,question_id', token, { method: 'POST', headers: { prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(answers) });
  const score = answers.filter((answer) => answer.is_correct).length;
  const total = questions.length;
  const session = (await db<DbRow[]>(`/rest/v1/quiz_sessions?id=eq.${encodeURIComponent(input.quizId)}&user_id=eq.${encodeURIComponent(user.id)}&select=difficulty`, token))[0];
  const recommendedDifficulty = nextDifficulty(session?.difficulty ?? 'medium', score / total);
  await db(`/rest/v1/quiz_sessions?id=eq.${encodeURIComponent(input.quizId)}&user_id=eq.${encodeURIComponent(user.id)}`, token, { method: 'PATCH', body: JSON.stringify({ status: 'submitted', score, total, submitted_at: new Date().toISOString() }) });
  return { quizId: input.quizId, score, total, percentage: Math.round((score / total) * 100), recommendedDifficulty, status: 'submitted' as const };
}

export async function explainQuizAnswer(quizId: string, questionId: string, user: AuthenticatedUser, token: string) {
  const rows = await db<DbRow[]>(`/rest/v1/quiz_questions?id=eq.${encodeURIComponent(questionId)}&quiz_id=eq.${encodeURIComponent(quizId)}&user_id=eq.${encodeURIComponent(user.id)}&select=*`, token);
  const question = rows[0];
  if (!question) throw new ApiError(404, 'QUESTION_NOT_FOUND', 'The quiz question could not be found.');
  return { questionId, explanation: question.explanation, correctAnswer: question.correct_answer, sourceReferences: question.source_references, status: 'complete' as const };
}

export async function getQuizReview(quizId: string, user: AuthenticatedUser, token: string) {
  const [sessions, questions, answers] = await Promise.all([
    db<DbRow[]>(`/rest/v1/quiz_sessions?id=eq.${encodeURIComponent(quizId)}&user_id=eq.${encodeURIComponent(user.id)}&select=*&limit=1`, token),
    db<DbRow[]>(`/rest/v1/quiz_questions?quiz_id=eq.${encodeURIComponent(quizId)}&user_id=eq.${encodeURIComponent(user.id)}&select=*&order=created_at.asc`, token),
    db<DbRow[]>(`/rest/v1/quiz_answers?quiz_id=eq.${encodeURIComponent(quizId)}&user_id=eq.${encodeURIComponent(user.id)}&select=*`, token),
  ]);
  const session = sessions[0];
  if (!session) throw new ApiError(404, 'QUIZ_NOT_FOUND', 'The quiz could not be found.');
  const answerByQuestion = new Map<string, DbRow>();
  for (const ans of answers) {
    answerByQuestion.set(String(ans.question_id), ans);
  }
  return {
    quizId: session.id,
    subject: session.subject,
    topic: session.topic,
    difficulty: session.difficulty,
    score: session.score ?? 0,
    total: session.total ?? questions.length,
    percentage: session.total ? Math.round(((session.score ?? 0) / session.total) * 100) : 0,
    submittedAt: session.submitted_at ?? session.created_at,
    questions: questions.map((q) => {
      const ans = answerByQuestion.get(String(q.id));
      return {
        id: q.id,
        question: q.question_text,
        options: Array.isArray(q.options) ? q.options : [],
        correctAnswer: q.correct_answer,
        userAnswer: ans?.answer ?? null,
        isCorrect: Boolean(ans?.is_correct),
        explanation: q.explanation,
      };
    }),
  };
}
