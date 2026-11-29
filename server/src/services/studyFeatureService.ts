import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { ApiError } from '../errors/apiError.js';
import type { AuthenticatedUser } from '../security/auth.js';
import { retrieveMaterialContext } from './materialRetrievalService.js';
import { getLlmProvider } from './llmProvider.js';
import { generateQuiz } from './quizSkill.js';

function cfg() { if (!env.supabaseUrl || !env.supabaseAnonKey) throw new ApiError(503, 'DATABASE_NOT_CONFIGURED', 'Supabase database is not configured.'); }
async function db<T>(path: string, token: string, init: RequestInit = {}): Promise<T> { cfg(); let r: Response; try { r = await fetch(`${env.supabaseUrl!.replace(/\/$/, '')}${path}`, { ...init, headers: { apikey: env.supabaseAnonKey!, authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(init.headers ?? {}) } }); } catch { throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'Supabase database service is unavailable.'); } const b = await r.json().catch(() => null); if (!r.ok) throw new ApiError(r.status === 404 ? 404 : 502, 'DATABASE_REQUEST_FAILED', b?.message || b?.error || 'Study feature operation failed.', b); return b as T; }
export async function saveProfile(input: any, user: AuthenticatedUser, token: string) { const rows = await db<any[]>('/rest/v1/study_profiles', token, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify({ user_id: user.id, display_name: input.displayName, learning_subjects: input.learningSubjects, teaching_subjects: input.teachingSubjects, availability: input.availability, discoverable: input.discoverable }) }); return rows[0]; }
export async function findMatch(subject: string, user: AuthenticatedUser, token: string) {
  const [myProfiles, profiles] = await Promise.all([
    db<any[]>(`/rest/v1/study_profiles?user_id=eq.${encodeURIComponent(user.id)}&select=*&limit=1`, token),
    db<any[]>(`/rest/v1/study_profiles?discoverable=eq.true&user_id=neq.${encodeURIComponent(user.id)}&select=*`, token),
  ]);
  const myAvailability: string[] = myProfiles[0]?.availability ?? [];
  const subjectLower = subject.toLowerCase();
  const subjectMatches = profiles.filter((p) =>
    [...(p.teaching_subjects ?? []), ...(p.learning_subjects ?? [])].some((s: string) =>
      String(s).toLowerCase().includes(subjectLower),
    ),
  );
  const candidate =
    subjectMatches.find((p) =>
      (p.availability ?? []).some((slot: string) => myAvailability.includes(slot)),
    ) ?? subjectMatches[0];
  if (!candidate) throw new ApiError(404, 'NO_STUDY_MATCH', 'No consented study partner is currently available for this subject.');
  const rows = await db<any[]>('/rest/v1/study_matches', token, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify({ id: crypto.randomUUID(), requester_id: user.id, candidate_id: candidate.user_id, subject }) });
  return { match: rows[0], partner: { userId: candidate.user_id, displayName: candidate.display_name, subject } };
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolveStudyMemberIds(identifiers: string[], currentUserId: string, token: string): Promise<string[]> {
  const resolved: string[] = [];
  for (const raw of identifiers) {
    const clean = raw.trim();
    if (!clean) continue;
    if (UUID_RE.test(clean)) {
      if (clean !== currentUserId) resolved.push(clean);
      continue;
    }
    const rows = await db<any[]>(
      `/rest/v1/study_profiles?display_name=ilike.${encodeURIComponent(clean)}&select=user_id&limit=1`,
      token,
    );
    if (!rows[0]?.user_id) {
      throw new ApiError(404, 'MEMBER_NOT_FOUND', `Could not find a user named "${clean}". Ask them to save their Study Profile first or use their user ID.`);
    }
    if (rows[0].user_id !== currentUserId) resolved.push(String(rows[0].user_id));
  }
  return [...new Set(resolved)];
}

export async function createGroup(input: any, user: AuthenticatedUser, token: string) { const memberIds = await resolveStudyMemberIds(input.memberIds ?? [], user.id, token); const groups = await db<any[]>('/rest/v1/study_groups', token, { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ name: input.name, subject: input.subject, created_by: user.id }) }); const group = groups[0]; await db('/rest/v1/study_group_members', token, { method: 'POST', body: JSON.stringify([{ group_id: group.id, user_id: user.id, role: 'owner' }, ...memberIds.map((id: string) => ({ group_id: group.id, user_id: id, role: 'member' }))]) }); return group; }
export async function listMessages(id: string, user: AuthenticatedUser, token: string) { await assertMember(id, user.id, token); return db<any[]>(`/rest/v1/study_group_messages?group_id=eq.${encodeURIComponent(id)}&select=*&order=created_at.asc&limit=100`, token); }
export async function sendMessage(id: string, body: string, user: AuthenticatedUser, token: string) { await assertMember(id, user.id, token); const rows = await db<any[]>('/rest/v1/study_group_messages', token, { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ group_id: id, user_id: user.id, body }) }); return rows[0]; }
export async function weeklyQuiz(id: string, questionCount: number, user: AuthenticatedUser, token: string) { await assertMember(id, user.id, token); const groups = await db<any[]>(`/rest/v1/study_groups?id=eq.${encodeURIComponent(id)}&limit=1`, token); const shared = await db<any[]>(`/rest/v1/study_group_materials?group_id=eq.${encodeURIComponent(id)}&select=material_id`, token); if (!groups[0] || !shared.length) throw new ApiError(422, 'GROUP_MATERIAL_REQUIRED', 'The group must explicitly share at least one learning material before generating a weekly quiz.'); return generateQuiz({ subject: groups[0].subject, topic: `Weekly ${groups[0].subject} group quiz`, materialIds: shared.map((row) => row.material_id), questionCount, difficulty: 'medium' }, user, token); }
async function assertMember(id: string, userId: string, token: string) { const rows = await db<any[]>(`/rest/v1/study_group_members?group_id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(userId)}&limit=1`, token); if (!rows[0]) throw new ApiError(403, 'GROUP_ACCESS_DENIED', 'You are not a member of this study group.'); }
export async function createRescue(input: any, user: AuthenticatedUser, token: string) { const evidence: any[] = []; for (const item of input.subjects) evidence.push(...(await retrieveMaterialContext({ query: `exam revision ${item.subject}`, materialIds: item.materialIds }, user, token)).flatMap((c) => c.passages)); const generated = await getLlmProvider().generate({ query: `Create a short-term study rescue plan for exam date ${input.examDate}, subjects ${input.subjects.map((s: any) => s.subject).join(', ')}, within ${input.availableMinutes} minutes. State assumptions.`, format: 'structured study plan', context: [{ materialId: evidence[0].materialId, materialVersionHash: evidence[0].materialVersionHash, title: evidence[0].title, passages: evidence }] }); const rows = await db<any[]>('/rest/v1/study_rescue_plans', token, { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ id: crypto.randomUUID(), user_id: user.id, exam_date: input.examDate, subjects: input.subjects, available_minutes: input.availableMinutes, assumptions: generated.limitations, plan: { content: generated.content }, evidence_references: evidence }) }); return { ...rows[0], status: 'complete' }; }
export async function createQuest(input: any, user: AuthenticatedUser, token: string) { const context = await retrieveMaterialContext({ query: `practice challenge ${input.subject}`, materialIds: input.materialIds }, user, token); const sources = context.flatMap((c) => c.passages); const generated = await getLlmProvider().generate({ query: `Create one small gamified learning quest for ${input.subject}. Use only the supplied passages.`, format: 'quest', context }); const rows = await db<any[]>('/rest/v1/learning_quests', token, { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ id: crypto.randomUUID(), user_id: user.id, subject: input.subject, title: `Practice quest: ${input.subject}`, description: generated.content, material_ids: input.materialIds, evidence_references: sources }) }); return { ...rows[0], status: 'available' }; }
