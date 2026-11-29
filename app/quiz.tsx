import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/lib/authContext';
import {
  BarChart3,
  Bot,
  Check,
  ChevronLeft,
  CircleAlert,
  Clock3,
  Code2,
  FileQuestion,
  Home,
  RotateCcw,
  Sparkles,
  Target,
  X,
} from 'lucide-react-native';
import { theme } from '@/lib/theme';
import {
  materialsApi,
  profileApi,
  quizApi,
  type LearningProfile,
  type MaterialItem,
  type QuizGenerationResponse,
  type QuizSubmissionResponse,
} from '@/lib/api';

type Screen =
  | 'subjects'
  | 'topics'
  | 'question'
  | 'selected'
  | 'confirm'
  | 'marking'
  | 'results'
  | 'review';

export default function Quiz() {
  const params = useLocalSearchParams<{ subject?: string; topic?: string }>();
  const [screen, setScreen] = useState<Screen>(params.subject || params.topic ? 'topics' : 'subjects');
  const [answer, setAnswer] = useState('');
  const [selectedSubject, setSelectedSubject] = useState(params.subject || '');
  const [topic, setTopic] = useState(params.topic || '');
  const [questions, setQuestions] = useState('5 questions');
  const [difficulty, setDifficulty] = useState('Mixed');
  const [quiz, setQuiz] = useState<QuizGenerationResponse | null>(null);
  const [submission, setSubmission] = useState<QuizSubmissionResponse | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answersByQuestion, setAnswersByQuestion] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [materials, setMaterials] = useState<MaterialItem[]>([]);
  const [profile, setProfile] = useState<LearningProfile | null>(null);
  const [loadingData, setLoadingData] = useState(true);
  const [quizStartedAt, setQuizStartedAt] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    Promise.all([
      materialsApi.list().catch(() => []),
      profileApi.get().catch(() => null),
    ])
      .then(([mats, prof]) => {
        const ready = mats.filter((m) => m.processing_status === 'ready');
        setMaterials(ready);
        setProfile(prof);
        if (!selectedSubject && ready.length > 0) {
          setSelectedSubject(ready[0].subject_id || 'General');
        }
        if (!topic && ready.length > 0) {
          setTopic(ready[0].title);
        }
      })
      .finally(() => setLoadingData(false));
  }, []);

  const startQuiz = async () => {
    setBusy(true); setError(null);
    try {
      const ready = materials.length > 0
        ? materials
        : (await materialsApi.list()).filter((material) => material.processing_status === 'ready');
      if (!ready.length) throw new Error('Upload and process relevant learning material before starting a quiz.');
      const subjectMaterials = ready.filter((m) => (m.subject_id || 'General') === selectedSubject);
      const targetMaterials = subjectMaterials.length > 0 ? subjectMaterials : ready;
      const generated = await quizApi.generate({
        subject: selectedSubject || targetMaterials[0].subject_id || 'General',
        topic: topic.trim() || targetMaterials[0].title,
        materialIds: targetMaterials.map((material) => material.id),
        difficulty: difficulty === 'Easy' || difficulty === 'Hard' ? difficulty.toLowerCase() as 'easy' | 'hard' : 'medium',
        questionCount: Number.parseInt(questions, 10) || 5,
      });
      setQuiz(generated);
      setCurrentIndex(0);
      setAnswersByQuestion({});
      setQuizStartedAt(Date.now());
      setElapsedSeconds(0);
      setScreen('question');
    } catch (caught: any) { setError(caught?.message ?? 'Unable to generate the quiz.'); }
    finally { setBusy(false); }
  };

  const submit = async () => {
    if (!quiz) return;
    setBusy(true); setError(null);
    try {
      const result = await quizApi.submit(quiz.quizId, Object.entries(answersByQuestion).map(([questionId, answer]) => ({ questionId, answer })));
      if (quizStartedAt) {
        setElapsedSeconds(Math.max(1, Math.round((Date.now() - quizStartedAt) / 1000)));
      }
      setSubmission(result); setScreen('results');
    } catch (caught: any) { setError(caught?.message ?? 'Unable to submit the quiz.'); }
    finally { setBusy(false); }
  };

  if (busy) return <CenterState title="Preparing your grounded quiz…" body="Retrieving your selected material and saving the quiz session." loading />;
  if (error) return <CenterState title="Quiz unavailable" body={error} onDone={() => { setError(null); setScreen('topics'); }} />;

  if (screen === 'subjects') {
    return (
      <SubjectScreen
        materials={materials}
        profile={profile}
        loading={loadingData}
        selectedSubject={selectedSubject}
        onSelectSubject={(s) => {
          setSelectedSubject(s);
          const matchingMat = materials.find((m) => (m.subject_id || 'General') === s);
          if (matchingMat) setTopic(matchingMat.title);
        }}
        onContinue={() => setScreen('topics')}
        onClose={() => router.back()}
      />
    );
  }

  if (screen === 'topics') {
    return (
      <TopicScreen
        subject={selectedSubject || 'General'}
        materials={materials}
        profile={profile}
        topic={topic}
        setTopic={setTopic}
        questions={questions}
        setQuestions={setQuestions}
        difficulty={difficulty}
        setDifficulty={setDifficulty}
        onBack={() => setScreen('subjects')}
        onStart={startQuiz}
      />
    );
  }

  if (screen === 'marking') {
    return (
      <CenterState
        title="Marking your answers…"
        body="The AI is checking your answers against grounded lecture notes and preparing step-by-step explanations."
        loading
        onDone={() => setScreen('results')}
      />
    );
  }

  if (screen === 'results') {
    return (
      <Results
        onReview={() => setScreen('review')}
        onDone={() => router.replace('/(tabs)/home')}
        onRetake={() => { setSubmission(null); setCurrentIndex(0); setQuizStartedAt(Date.now()); setScreen('question'); }}
        percentage={submission?.percentage ?? 0}
        score={submission?.score ?? 0}
        total={submission?.total ?? quiz?.questions.length ?? 0}
        elapsedSeconds={elapsedSeconds}
        topic={topic}
      />
    );
  }

  if (screen === 'review') {
    return (
      <Review
        onBack={() => setScreen('results')}
        onDone={() => router.replace('/(tabs)/home')}
        quiz={quiz}
        answers={answersByQuestion}
      />
    );
  }

  return (
    <QuestionScreen
      screen={screen}
      topic={topic}
      question={quiz?.questions[currentIndex]}
      questionNumber={currentIndex + 1}
      totalQuestions={quiz?.questions.length ?? 0}
      answer={quiz ? answersByQuestion[quiz.questions[currentIndex]?.id] ?? '' : answer}
      setAnswer={(value) => { if (quiz?.questions[currentIndex]) setAnswersByQuestion((previous) => ({ ...previous, [quiz.questions[currentIndex].id]: value })); else setAnswer(value); }}
      onNext={() => { if (!quiz) return; if (currentIndex >= quiz.questions.length - 1) setScreen('confirm'); else { setCurrentIndex((index) => index + 1); setScreen('question'); } }}
      onCancel={() => setScreen('topics')}
      onKeepGoing={() => setScreen('question')}
      onSubmit={submit}
    />
  );
}

function Header({
  title,
  close = false,
  onBack,
}: {
  title: string;
  close?: boolean;
  onBack?: () => void;
}) {
  return (
    <View style={s.header}>
      <Pressable
        onPress={onBack ?? (() => router.back())}
        style={s.back}
        accessibilityLabel={close ? 'Close quiz' : 'Go back'}
      >
        {close ? (
          <X size={22} color={theme.colors.text} />
        ) : (
          <ChevronLeft size={24} color={theme.colors.text} />
        )}
      </Pressable>
      <Text style={s.headerTitle}>{title}</Text>
      <View style={{ width: 40 }} />
    </View>
  );
}

function SubjectScreen({
  materials,
  profile,
  loading,
  selectedSubject,
  onSelectSubject,
  onContinue,
  onClose,
}: {
  materials: MaterialItem[];
  profile: LearningProfile | null;
  loading: boolean;
  selectedSubject: string;
  onSelectSubject: (name: string) => void;
  onContinue: () => void;
  onClose: () => void;
}) {
  const palette = ['#2563EB', '#7C3AED', '#16A34A', '#D97706'];
  const icons = [Target, Code2, BarChart3, FileQuestion];

  // Build subject cards from uploaded materials + profile subjectMastery
  const subjectMap = new Map<string, { materialsCount: number; percentage: number }>();
  for (const m of materials) {
    const subj = m.subject_id || 'General';
    const existing = subjectMap.get(subj) ?? { materialsCount: 0, percentage: 0 };
    existing.materialsCount += 1;
    subjectMap.set(subj, existing);
  }
  for (const sm of profile?.subjectMastery ?? []) {
    const existing = subjectMap.get(sm.subject) ?? { materialsCount: 0, percentage: 0 };
    existing.percentage = sm.percentage;
    subjectMap.set(sm.subject, existing);
  }

  const subjects = Array.from(subjectMap.entries()).map(([name, info], idx) => ({
    name,
    count: `${info.materialsCount} material${info.materialsCount === 1 ? '' : 's'}`,
    score: `${info.percentage}%`,
    percentage: info.percentage,
    Icon: icons[idx % icons.length],
    color: palette[idx % palette.length],
  }));

  const topRec = profile?.recommendations?.[0];
  const topWeak = profile?.weakTopics?.[0];

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <Header title="Practice Quiz" close onBack={onClose} />
      <ScrollView
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
      >
        <Text style={s.heroTitle}>What do you want to practise?</Text>
        <Text style={s.subtitle}>Pick a subject from your uploaded materials to customize topics and difficulty.</Text>

        {loading ? (
          <View style={{ paddingVertical: 32, alignItems: 'center' }}>
            <ActivityIndicator size="large" color={theme.colors.blue} />
          </View>
        ) : subjects.length === 0 ? (
          <View style={s.recommend}>
            <Sparkles size={20} color={theme.colors.blue} />
            <View style={{ flex: 1 }}>
              <Text style={s.recommendLabel}>NO MATERIALS UPLOADED YET</Text>
              <Text style={s.recommendTitle}>Upload study materials to generate quizzes</Text>
              <Text style={s.recommendBody}>
                Quizzes are strictly grounded in your uploaded PDFs, notes, and slides.
              </Text>
              <Pressable
                style={[s.primary, { marginTop: 12 }]}
                onPress={() => router.push('/materials')}
              >
                <Text style={s.primaryText}>Go to Materials</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={s.subjectGrid}>
            {subjects.map(({ name, count, score, percentage, Icon, color }) => (
              <Pressable
                key={name}
                onPress={() => {
                  onSelectSubject(name);
                  onContinue();
                }}
                style={[
                  s.subjectCard,
                  selectedSubject === name && s.subjectSelected,
                ]}
              >
                <View style={[s.subjectIcon, { backgroundColor: `${color}18` }]}>
                  <Icon size={24} color={color} />
                </View>
                <Text style={s.subjectName}>{name}</Text>
                <View style={s.subjectMeta}>
                  <Text style={s.metaText}>{count}</Text>
                  <Text style={{ color, fontWeight: '700' }}>{score}</Text>
                </View>
                <View style={s.miniBar}>
                  <View
                    style={[
                      s.miniFill,
                      { width: `${Math.min(100, Math.max(0, percentage))}%` as `${number}%`, backgroundColor: color },
                    ]}
                  />
                </View>
              </Pressable>
            ))}
          </View>
        )}

        {(topRec || topWeak) && (
          <View style={s.recommend}>
            <Sparkles size={20} color={theme.colors.violet} />
            <View style={{ flex: 1 }}>
              <Text style={s.recommendLabel}>AI ADAPTIVE RECOMMENDATION</Text>
              <Text style={s.recommendTitle}>
                Suggested: {topRec?.topic || topWeak?.topic}
              </Text>
              <Text style={s.recommendBody}>
                {topRec?.reason || `Your mastery on ${topWeak?.topic} is ${topWeak?.percentage}%. Practice now to improve.`}
              </Text>
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function TopicScreen({
  subject,
  materials,
  profile,
  topic,
  setTopic,
  questions,
  setQuestions,
  difficulty,
  setDifficulty,
  onBack,
  onStart,
}: {
  subject: string;
  materials: MaterialItem[];
  profile: LearningProfile | null;
  topic: string;
  setTopic: (v: string) => void;
  questions: string;
  setQuestions: (v: string) => void;
  difficulty: string;
  setDifficulty: (v: string) => void;
  onBack: () => void;
  onStart: () => void;
}) {
  const subjectProgress = (profile?.progress ?? []).filter((p) => p.subject === subject);
  const subjectMaterials = materials.filter((m) => (m.subject_id || 'General') === subject);

  const topicsMap = new Map<string, { score: string; badge: string }>();
  for (const p of subjectProgress) {
    const badge = p.percentage < 60 ? 'Needs revision' : p.percentage >= 80 ? 'Mastered' : 'Good';
    topicsMap.set(p.topic, { score: `Last score ${p.percentage}%`, badge });
  }
  for (const m of subjectMaterials) {
    if (!topicsMap.has(m.title)) {
      topicsMap.set(m.title, { score: 'From uploaded material', badge: 'Ready' });
    }
  }
  const topics = Array.from(topicsMap.entries()).map(([name, info]) => [name, info.score, info.badge] as const);

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <Header title={subject} onBack={onBack} />
      <ScrollView
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
      >
        <Text style={s.sectionTitle}>Select or Enter a Topic</Text>
        <View style={[s.topic, { paddingVertical: 10, marginBottom: 14 }]}>
          <TextInput
            value={topic}
            onChangeText={setTopic}
            placeholder="Type a topic from your notes..."
            placeholderTextColor={theme.colors.muted}
            style={{ flex: 1, fontSize: 15, color: theme.colors.text }}
          />
        </View>
        {topics.map(([name, score, badge]) => (
          <Pressable
            key={name}
            style={[s.topic, topic === name && s.topicSelected]}
            onPress={() => setTopic(name)}
          >
            <View style={{ flex: 1 }}>
              <Text style={s.topicName}>{name}</Text>
              <Text style={s.topicScore}>{score}</Text>
              {badge ? (
                <Text
                  style={[
                    s.badge,
                    badge === 'Needs revision'
                      ? s.badgeRevision
                      : s.badgeMastered,
                  ]}
                >
                  {badge}
                </Text>
              ) : null}
            </View>
            {topic === name ? (
              <Check size={22} color={theme.colors.blue} />
            ) : (
              <View style={s.radio} />
            )}
          </Pressable>
        ))}

        <Choice
          title="Number of questions"
          values={['5 questions', '10 questions', '15 questions']}
          selected={questions}
          onSelect={setQuestions}
        />
        <Choice
          title="Difficulty"
          values={['Easy', 'Mixed', 'Hard']}
          selected={difficulty}
          onSelect={setDifficulty}
        />

        <Pressable style={s.primary} onPress={onStart}>
          <Target size={18} color="#FFFFFF" />
          <Text style={s.primaryText}>Start Quiz</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

function Choice({
  title,
  values,
  selected,
  onSelect,
}: {
  title: string;
  values: string[];
  selected: string;
  onSelect: (v: string) => void;
}) {
  return (
    <View style={{ marginTop: 20 }}>
      <Text style={s.choiceTitle}>{title}</Text>
      <View style={s.choiceRow}>
        {values.map((value) => (
          <Pressable
            key={value}
            onPress={() => onSelect(value)}
            style={[s.choice, selected === value && s.choiceSelected]}
          >
            <Text style={[s.choiceText, selected === value && s.choiceTextActive]}>
              {value}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function QuestionScreen({
  screen,
  topic,
  question,
  questionNumber,
  totalQuestions,
  answer,
  setAnswer,
  onNext,
  onCancel,
  onKeepGoing,
  onSubmit,
}: {
  screen: Screen;
  topic: string;
  question?: { id: string; question: string; options: string[]; difficulty: 'easy' | 'medium' | 'hard' };
  questionNumber: number;
  totalQuestions: number;
  answer: string;
  setAnswer: (v: string) => void;
  onNext: () => void;
  onCancel: () => void;
  onKeepGoing: () => void;
  onSubmit: () => void;
}) {
  const confirmed = screen === 'confirm';

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <Header title={topic} close onBack={onCancel} />
      <ScrollView
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.questionHeader}>
          <Text style={s.sectionTitle}>
            Question {questionNumber} of {totalQuestions}
          </Text>
          <Text style={s.diffPill}>Mixed difficulty</Text>
        </View>

        <View style={s.progress}>
          <View
            style={[
              s.progressFill,
              {
                width: `${
                  screen === 'confirm'
                    ? 100
                    : totalQuestions > 0
                      ? Math.min(100, Math.round((questionNumber / totalQuestions) * 100))
                      : 0
                }%`,
              },
            ]}
          />
        </View>

        <View style={s.questionCard}>
          <Text style={s.questionLabel}>
            QUESTION {screen === 'confirm' ? '10' : '3'}
          </Text>
          <Text style={s.questionTitle}>
            {question?.question ?? 'No question is loaded.'}
          </Text>
        </View>

        {(question?.options ?? []).map((item, i) => (
          <Pressable
            key={item}
            style={[s.answerOption, answer === item && s.answerSelected]}
            onPress={() => setAnswer(item)}
          >
            <Text
              style={[
                s.answerLetter,
                answer === item && s.answerLetterSelected,
              ]}
            >
              {String.fromCharCode(65 + i)}
            </Text>
            <Text style={s.answerText}>{item}</Text>
          </Pressable>
        ))}

        <View style={s.answerFooter}>
          <View style={s.dots}>
            {Array.from({ length: totalQuestions }).map((_, i) => (
              <View
                key={i}
                style={[
                  s.dot,
                i < questionNumber - 1 && s.dotActive,
                ]}
              />
            ))}
          </View>
          <Text style={s.metaText}>
            {questionNumber - 1} of {totalQuestions} answered
          </Text>
        </View>

        <View style={s.buttonRow}>
          <Pressable style={s.secondaryButton} onPress={onCancel}>
            <Text style={s.secondaryButtonText}>Back to Topics</Text>
          </Pressable>
          <Pressable
            style={s.primarySmall}
            onPress={confirmed ? onSubmit : onNext}
          >
            <Text style={s.primaryText}>{confirmed ? 'Submit' : 'Next'}</Text>
          </Pressable>
        </View>
      </ScrollView>

      {confirmed && (
        <View style={s.modalBackdrop}>
          <View style={s.modal}>
            <View style={s.modalIcon}>
              <CircleAlert size={26} color={theme.colors.blue} />
            </View>
            <Text style={s.modalTitle}>Submit your quiz?</Text>
            <Text style={s.modalBody}>
              You've answered all questions. You cannot change your answers after submitting.
            </Text>
            <View style={s.buttonRow}>
              <Pressable style={s.secondaryButton} onPress={onKeepGoing}>
                <Text style={s.secondaryButtonText}>Review again</Text>
              </Pressable>
              <Pressable style={s.primarySmall} onPress={onSubmit}>
                <Text style={s.primaryText}>Confirm & Submit</Text>
              </Pressable>
            </View>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

function CenterState({
  title,
  body,
  loading,
  onDone,
}: {
  title: string;
  body: string;
  loading?: boolean;
  onDone?: () => void;
}) {
  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <Header title="" close />
      <View style={s.center}>
        {loading && (
          <View style={s.loaderWrap}>
            <ActivityIndicator size="large" color={theme.colors.blue} />
          </View>
        )}
        <Text style={s.centerTitle}>{title}</Text>
        <Text style={s.centerBody}>{body}</Text>
        {onDone ? (
          <Pressable style={s.primary} onPress={onDone}>
            <Text style={s.primaryText}>View Results</Text>
          </Pressable>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

function Results({
  onReview,
  onDone,
  onRetake,
  percentage = 0,
  score = 0,
  total = 0,
  elapsedSeconds = 0,
  topic = 'this topic',
  weakTopics = [],
}: {
  onReview: () => void;
  onDone: () => void;
  onRetake: () => void;
  percentage: number;
  score: number;
  total: number;
  elapsedSeconds?: number;
  topic?: string;
  weakTopics?: string[];
}) {
  const { user } = useAuth();
  const firstName = user?.name?.trim().split(/\s+/)[0] || 'Student';
  const mins = Math.floor(elapsedSeconds / 60);
  const secs = elapsedSeconds % 60;
  const formattedTime = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <Header title="Quiz Results" close onBack={onDone} />
      <ScrollView
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.scoreCircle}>
          <Text style={s.scoreText}>{percentage}%</Text>
          <Text style={s.scoreSub}>{score} of {total} correct</Text>
        </View>

        <Text style={s.resultsTitle}>
          {percentage >= 80 ? `Great work, ${firstName}!` : `Good effort, ${firstName}!`}
        </Text>
        <Text style={s.subtitle}>
          {percentage >= 80
            ? `You scored ${percentage}% on ${topic}. Keep up the strong mastery!`
            : `You scored ${percentage}% on ${topic}. Review the explanations below to strengthen weak areas.`}
        </Text>

        <View style={s.statRow}>
          {[
            [formattedTime, 'Time taken', Clock3],
            [String(score), 'Correct', Check],
            [String(Math.max(0, total - score)), 'Incorrect', X],
          ].map(([value, label, Icon]) => {
            const StatIcon = Icon as React.ComponentType<{
              size?: number;
              color?: string;
            }>;
            return (
              <View style={s.stat} key={String(label)}>
                <StatIcon size={16} color={theme.colors.secondary} />
                <Text style={s.statValue}>{String(value)}</Text>
                <Text style={s.metaText}>{String(label)}</Text>
              </View>
            );
          })}
        </View>

        <Text style={s.sectionTitle}>Topic Summary</Text>
        <View style={s.topicScoreItem}>
          <View style={s.subjectMeta}>
            <Text style={s.breakdownName}>{topic}</Text>
            <Text style={{ color: percentage >= 80 ? '#16A34A' : percentage >= 60 ? '#D97706' : '#DC2626', fontWeight: '700' }}>
              {score}/{total}
            </Text>
          </View>
          <View style={s.miniBar}>
            <View
              style={[
                s.miniFill,
                {
                  width: `${Math.min(100, Math.max(0, percentage))}%`,
                  backgroundColor: percentage >= 80 ? '#16A34A' : percentage >= 60 ? '#D97706' : '#DC2626',
                },
              ]}
            />
          </View>
        </View>
        {weakTopics.length > 0 && (
          <Text style={[s.metaText, { marginTop: 6, marginBottom: 8 }]}>
            Focus areas: {weakTopics.join(', ')}
          </Text>
        )}

        <Pressable style={s.primary} onPress={onReview}>
          <Sparkles size={18} color="#FFFFFF" />
          <Text style={s.primaryText}>Review Answers & AI Explanations</Text>
        </Pressable>

        <Pressable style={s.secondary} onPress={onRetake}>
          <RotateCcw size={18} color={theme.colors.blue} />
          <Text style={s.secondaryText}>Retake Quiz</Text>
        </Pressable>

        <Pressable style={s.outlineHomeButton} onPress={onDone}>
          <Home size={18} color={theme.colors.secondary} />
          <Text style={s.outlineHomeText}>Return to Home Dashboard</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

function Review({
  onBack,
  onDone,
  quiz,
  answers,
}: {
  onBack: () => void;
  onDone: () => void;
  quiz: QuizGenerationResponse | null;
  answers: Record<string, string>;
}) {
  const [reviewIndex, setReviewIndex] = useState(0);
  const [loadingExplanation, setLoadingExplanation] = useState(false);
  const [explanations, setExplanations] = useState<
    Record<string, { explanation: string; correctAnswer: string; userAnswer?: string | null; sourceReferences: unknown[] }>
  >({});

  const questionsList = quiz?.questions ?? [];
  const currentQuestion = questionsList[reviewIndex];

  // Preload all review answers + explanations from /api/quiz/:quizId/review
  useEffect(() => {
    if (!quiz?.quizId) return;
    let active = true;
    setLoadingExplanation(true);
    quizApi
      .review(quiz.quizId)
      .then((res) => {
        if (!active || !res?.questions) return;
        const next: Record<string, { explanation: string; correctAnswer: string; userAnswer?: string | null; sourceReferences: unknown[] }> = {};
        for (const q of res.questions) {
          next[q.id] = {
            explanation: q.explanation,
            correctAnswer: q.correctAnswer,
            userAnswer: q.userAnswer,
            sourceReferences: [],
          };
        }
        setExplanations((prev) => ({ ...next, ...prev }));
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingExplanation(false);
      });
    return () => {
      active = false;
    };
  }, [quiz?.quizId]);

  useEffect(() => {
    if (!quiz?.quizId || !currentQuestion?.id) return;
    if (explanations[currentQuestion.id]) return;

    let active = true;
    setLoadingExplanation(true);
    quizApi
      .explain(quiz.quizId, currentQuestion.id)
      .then((res) => {
        if (active) {
          setExplanations((prev) => ({
            ...prev,
            [currentQuestion.id]: {
              explanation: res.explanation,
              correctAnswer: res.correctAnswer,
              sourceReferences: res.sourceReferences ?? [],
            },
          }));
        }
      })
      .catch((err) => {
        console.warn('Failed to load grounded explanation', err);
      })
      .finally(() => {
        if (active) setLoadingExplanation(false);
      });

    return () => {
      active = false;
    };
  }, [quiz?.quizId, currentQuestion?.id, explanations]);

  const currentExplanation = currentQuestion ? explanations[currentQuestion.id] : null;
  const userAnswer = currentQuestion ? (answers[currentQuestion.id] ?? currentExplanation?.userAnswer ?? undefined) : undefined;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <Header title="Review Answers" onBack={onBack} />
      <ScrollView
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.questionHeader}>
          <Text style={s.sectionTitle}>
            Question {reviewIndex + 1} of {questionsList.length || 0}
          </Text>
          <Text style={s.badgeRevision}>Review</Text>
        </View>

        <View style={s.questionCard}>
          <Text style={s.questionTitle}>{currentQuestion?.question ?? 'No question available.'}</Text>
          <Text style={s.metaText}>Topic: {quiz?.topic}</Text>
        </View>

        {(currentQuestion?.options ?? []).map((item, i) => {
          const isCorrect = currentExplanation?.correctAnswer === item;
          const isUserChoice = userAnswer === item;
          const isWrongChoice = isUserChoice && currentExplanation && !isCorrect;

          return (
            <View
              key={item}
              style={[
                s.answerOption,
                isCorrect && s.correct,
                isWrongChoice && s.wrong,
              ]}
            >
              <Text style={s.answerLetter}>{String.fromCharCode(65 + i)}</Text>
              <Text style={s.answerText}>{item}</Text>
              {isCorrect && <Check size={20} color={theme.colors.green} />}
              {isWrongChoice && <X size={20} color="#DC2626" />}
            </View>
          );
        })}

        {/* Your Answer vs Correct Answer Summary */}
        <View style={{ marginTop: 4, marginBottom: 10, padding: 12, borderRadius: 12, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border }}>
          <Text style={{ fontSize: 13, color: theme.colors.secondary, marginBottom: 4 }}>
            Your answer:{' '}
            <Text style={{ fontWeight: '700', color: currentExplanation && userAnswer === currentExplanation.correctAnswer ? theme.colors.green : '#DC2626' }}>
              {userAnswer || 'Not answered'}
            </Text>
          </Text>
          {currentExplanation?.correctAnswer ? (
            <Text style={{ fontSize: 13, color: theme.colors.secondary }}>
              Correct answer:{' '}
              <Text style={{ fontWeight: '700', color: theme.colors.green }}>
                {currentExplanation.correctAnswer}
              </Text>
            </Text>
          ) : null}
        </View>

        {/* Grounded Explanation Box */}
        <View style={s.explanation}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
            <Sparkles size={16} color={theme.colors.violet} />
            <Text style={s.recommendLabel}>AI STEP-BY-STEP EXPLANATION</Text>
          </View>
          {loadingExplanation && !currentExplanation ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 }}>
              <ActivityIndicator size="small" color={theme.colors.violet} />
              <Text style={s.explanationText}>Retrieving grounded explanation from your material…</Text>
            </View>
          ) : (
            <>
              <Text style={s.explanationText}>
                {(() => {
                  const raw = currentExplanation?.explanation ?? '';
                  const cleaned = raw.replace(/[\uFFFD\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim();
                  const alphaCount = (cleaned.match(/[a-zA-Z0-9\s.,!?'"():;\-]/g) || []).length;
                  if (!cleaned || (cleaned.length > 20 && alphaCount / cleaned.length < 0.7)) {
                    return 'This answer is derived directly from your grounded course materials.';
                  }
                  return cleaned;
                })()}
              </Text>
              {currentExplanation?.correctAnswer ? (
                <Text style={[s.explanationSource, { marginTop: 6, color: theme.colors.text }]}>
                  Grounded answer: {currentExplanation.correctAnswer}
                </Text>
              ) : null}
              <Text style={s.explanationSource}>
                {currentExplanation?.sourceReferences?.length
                  ? `Source: Verified against ${currentExplanation.sourceReferences.length} passage(s) in uploaded material.`
                  : 'Source references are stored with this quiz.'}
              </Text>
            </>
          )}
        </View>

        {/* Navigation between questions */}
        <View style={s.buttonRow}>
          <Pressable
            style={[s.secondaryButton, reviewIndex === 0 && { opacity: 0.5 }]}
            disabled={reviewIndex === 0}
            onPress={() => setReviewIndex((i) => Math.max(0, i - 1))}
          >
            <Text style={s.secondaryButtonText}>Previous Question</Text>
          </Pressable>
          <Pressable
            style={[
              s.secondaryButton,
              reviewIndex >= questionsList.length - 1 && { opacity: 0.5 },
            ]}
            disabled={reviewIndex >= questionsList.length - 1}
            onPress={() => setReviewIndex((i) => Math.min(questionsList.length - 1, i + 1))}
          >
            <Text style={s.secondaryButtonText}>Next Question</Text>
          </Pressable>
        </View>

        {/* Ask AI Tutor why wrong */}
        <Pressable
          style={s.whyWrongButton}
          onPress={() =>
            router.push({
              pathname: '/(tabs)/whiteboard',
              params: {
                mode: 'ai',
                autoPrompt: `Explain why my answer "${userAnswer || 'none'}" was wrong for the question: "${currentQuestion?.question ?? ''}".${currentExplanation?.correctAnswer ? ` The correct answer is "${currentExplanation.correctAnswer}".` : ''}`,
              },
            })
          }
        >
          <Bot size={18} color={theme.colors.violet} />
          <Text style={s.whyWrongText}>Ask AI Tutor why I got this wrong</Text>
        </Pressable>

        <Pressable style={s.primary} onPress={onDone}>
          <Home size={18} color="#FFFFFF" />
          <Text style={s.primaryText}>Done · Back to Home</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: theme.colors.bg,
  },
  header: {
    height: 56,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: theme.colors.surface,
  },
  back: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: theme.colors.text,
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  heroTitle: {
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
    color: theme.colors.text,
    marginTop: 8,
  },
  subtitle: {
    textAlign: 'center',
    color: theme.colors.secondary,
    marginTop: 6,
    lineHeight: 20,
    fontSize: 14,
  },
  subjectGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 20,
  },
  subjectCard: {
    width: '48%',
    padding: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.surface,
    ...theme.shadows.card,
  },
  subjectSelected: {
    borderColor: theme.colors.blue,
    borderWidth: 2,
  },
  subjectIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subjectName: {
    fontWeight: '700',
    fontSize: 15,
    marginTop: 12,
    color: theme.colors.text,
  },
  subjectMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  metaText: {
    color: theme.colors.secondary,
    fontSize: 12,
  },
  miniBar: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#E2E8F0',
    marginTop: 8,
    overflow: 'hidden',
  },
  miniFill: {
    height: 6,
    borderRadius: 3,
  },
  recommend: {
    marginTop: 20,
    padding: 16,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.violetSoft,
    borderWidth: 1,
    borderColor: theme.colors.violetBorder,
    flexDirection: 'row',
    gap: 12,
  },
  recommendLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: theme.colors.violet,
    letterSpacing: 0.8,
  },
  recommendTitle: {
    fontWeight: '700',
    fontSize: 15,
    color: theme.colors.text,
    marginTop: 4,
  },
  recommendBody: {
    marginTop: 4,
    color: theme.colors.secondary,
    lineHeight: 18,
    fontSize: 13,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: theme.colors.text,
    marginTop: 8,
    marginBottom: 8,
  },
  topic: {
    minHeight: 68,
    marginTop: 10,
    padding: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    ...theme.shadows.sm,
  },
  topicSelected: {
    borderColor: theme.colors.blue,
    borderWidth: 2,
    backgroundColor: theme.colors.blueLight,
  },
  topicName: {
    fontWeight: '700',
    fontSize: 15,
    color: theme.colors.text,
  },
  topicScore: {
    fontSize: 12,
    color: theme.colors.secondary,
    marginTop: 2,
  },
  badge: {
    alignSelf: 'flex-start',
    marginTop: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: theme.radius.full,
    fontSize: 11,
    fontWeight: '700',
  },
  badgeRevision: {
    color: theme.colors.red,
    backgroundColor: theme.colors.redSoft,
  },
  badgeMastered: {
    color: theme.colors.green,
    backgroundColor: theme.colors.greenSoft,
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: theme.colors.muted,
  },
  choiceTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.text,
    marginBottom: 8,
  },
  choiceRow: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    overflow: 'hidden',
    backgroundColor: theme.colors.surface,
  },
  choice: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
  },
  choiceSelected: {
    backgroundColor: theme.colors.blue,
  },
  choiceText: {
    fontSize: 12,
    color: theme.colors.secondary,
  },
  choiceTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  primary: {
    height: 48,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.blue,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 20,
    ...theme.shadows.sm,
  },
  primarySmall: {
    flex: 1,
    height: 46,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  secondary: {
    height: 48,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.blueBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 10,
  },
  secondaryText: {
    color: theme.colors.blue,
    fontWeight: '700',
    fontSize: 14,
  },
  questionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  diffPill: {
    fontSize: 12,
    color: theme.colors.secondary,
  },
  progress: {
    height: 6,
    backgroundColor: '#E2E8F0',
    borderRadius: 3,
    marginTop: 8,
    overflow: 'hidden',
  },
  progressFill: {
    height: 6,
    backgroundColor: theme.colors.blue,
    borderRadius: 3,
  },
  questionCard: {
    padding: 16,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
    marginTop: 16,
    ...theme.shadows.card,
  },
  questionLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: theme.colors.blue,
    letterSpacing: 0.8,
  },
  questionTitle: {
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 24,
    marginTop: 6,
    color: theme.colors.text,
  },
  answerOption: {
    minHeight: 56,
    padding: 14,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 10,
  },
  answerSelected: {
    borderColor: theme.colors.blue,
    borderWidth: 2,
    backgroundColor: theme.colors.blueLight,
  },
  answerLetter: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: theme.colors.bg,
    textAlign: 'center',
    textAlignVertical: 'center',
    fontWeight: '700',
    color: theme.colors.text,
    lineHeight: 32,
  },
  answerLetterSelected: {
    backgroundColor: theme.colors.blue,
    color: '#FFFFFF',
  },
  answerText: {
    flex: 1,
    color: theme.colors.text,
    fontSize: 14,
    fontWeight: '500',
  },
  answerFooter: {
    marginTop: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dots: {
    flexDirection: 'row',
    gap: 6,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  dotActive: {
    backgroundColor: theme.colors.blue,
    borderColor: theme.colors.blue,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 22,
  },
  secondaryButton: {
    flex: 1,
    height: 46,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.surface,
  },
  secondaryButtonText: {
    color: theme.colors.secondary,
    fontWeight: '600',
    fontSize: 14,
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(15,23,42,.45)',
    justifyContent: 'center',
    padding: 20,
  },
  modal: {
    padding: 24,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    ...theme.shadows.elevated,
  },
  modalIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: theme.colors.blueLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    fontSize: 19,
    fontWeight: '800',
    marginTop: 14,
    color: theme.colors.text,
  },
  modalBody: {
    textAlign: 'center',
    color: theme.colors.secondary,
    marginTop: 8,
    lineHeight: 20,
    fontSize: 13,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loaderWrap: {
    marginBottom: 20,
  },
  centerTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: theme.colors.text,
  },
  centerBody: {
    textAlign: 'center',
    color: theme.colors.secondary,
    marginTop: 10,
    lineHeight: 20,
    fontSize: 14,
  },
  scoreCircle: {
    alignSelf: 'center',
    width: 140,
    height: 140,
    borderRadius: 70,
    borderWidth: 10,
    borderColor: theme.colors.blue,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    backgroundColor: theme.colors.surface,
  },
  scoreText: {
    fontSize: 32,
    fontWeight: '800',
    color: theme.colors.blue,
  },
  scoreSub: {
    fontSize: 12,
    color: theme.colors.secondary,
    marginTop: 2,
  },
  resultsTitle: {
    textAlign: 'center',
    fontSize: 22,
    fontWeight: '800',
    marginTop: 18,
    color: theme.colors.text,
  },
  statRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 20,
  },
  stat: {
    flex: 1,
    padding: 12,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 18,
    fontWeight: '800',
    marginTop: 6,
    color: theme.colors.text,
  },
  topicScoreItem: {
    marginTop: 12,
  },
  breakdownName: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.text,
  },
  outlineHomeButton: {
    height: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 10,
  },
  outlineHomeText: {
    color: theme.colors.secondary,
    fontWeight: '600',
    fontSize: 14,
  },
  filters: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  filterActivePill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: theme.radius.full,
    backgroundColor: theme.colors.blue,
    color: '#fff',
    fontWeight: '700',
    fontSize: 12,
  },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: theme.radius.full,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
    color: theme.colors.secondary,
    fontSize: 12,
  },
  correct: {
    borderColor: theme.colors.green,
    backgroundColor: theme.colors.greenSoft,
  },
  wrong: {
    borderColor: theme.colors.red,
    backgroundColor: theme.colors.redSoft,
  },
  explanation: {
    marginTop: 18,
    padding: 16,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.violetSoft,
    borderWidth: 1,
    borderColor: theme.colors.violetBorder,
  },
  explanationText: {
    fontSize: 13,
    color: theme.colors.text,
    lineHeight: 20,
  },
  explanationSource: {
    fontSize: 11,
    color: theme.colors.violet,
    fontWeight: '700',
    marginTop: 8,
  },
  whyWrongButton: {
    height: 48,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.violetBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 14,
  },
  whyWrongText: {
    color: theme.colors.violet,
    fontWeight: '700',
    fontSize: 14,
  },
});
