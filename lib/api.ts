import { clearSession, getSession, type AuthSession, type AuthUser } from './sessionStore';

function getApiUrl(): string {
  const url = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';
  return url.replace(/\/+$/, '');
}

export class ApiClientError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

type SessionExpiryHandler = () => void;
let sessionExpiryHandler: SessionExpiryHandler | null = null;

export function registerSessionExpiryHandler(handler: SessionExpiryHandler | null) {
  sessionExpiryHandler = handler;
}

export interface ApiResponseError {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
  requestId?: string;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  requiresAuth = true,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (requiresAuth) {
    const session = await getSession();
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`;
    }
  }

  let response: Response;
  try {
    response = await fetch(`${getApiUrl()}${path}`, {
      ...options,
      headers,
    });
  } catch (networkErr: any) {
    throw new ApiClientError(
      0,
      'NETWORK_ERROR',
      networkErr?.message || 'Unable to connect to the Study4All API server.',
    );
  }

  // Handle 204 No Content
  if (response.status === 204) {
    return {} as T;
  }

  let data: any;
  const rawText = await response.text();
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    data = { error: { message: rawText } };
  }

  if (!response.ok) {
    const errorCode = data?.error?.code ?? (response.status === 404 ? 'NOT_FOUND' : 'API_ERROR');
    const errorMessage = data?.error?.message ?? `Request failed with status ${response.status}`;
    const errorDetails = data?.error?.details;
    const requestId = data?.requestId;

    // Detect session expiry or unauthenticated rejection on protected route
    if (
      requiresAuth &&
      response.status === 401 &&
      (errorCode === 'INVALID_ACCESS_TOKEN' || errorCode === 'AUTHENTICATION_REQUIRED')
    ) {
      if (sessionExpiryHandler) {
        sessionExpiryHandler();
      }
    }

    throw new ApiClientError(
      response.status,
      errorCode,
      errorMessage,
      errorDetails,
      requestId,
    );
  }

  return data as T;
}

export interface LoginParams {
  email: string;
  password: string;
}

export interface RegisterParams {
  email: string;
  password: string;
  name: string;
  level?: string;
}

export interface ForgotPasswordParams {
  email: string;
}

export interface AuthSessionResponse {
  session: {
    access_token?: string;
    refresh_token?: string;
    token_type?: string;
    expires_in?: number;
    user?: {
      id?: string;
      email?: string;
      user_metadata?: {
        full_name?: string;
        academic_level?: string;
      };
    };
  };
}

export const authApi = {
  login: async (credentials: LoginParams): Promise<AuthSession> => {
    const res = await request<AuthSessionResponse>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify(credentials),
      },
      false,
    );

    const s = res.session;
    const user: AuthUser | undefined = s.user?.id
      ? {
          id: s.user.id,
          email: s.user.email ?? credentials.email,
          name: s.user.user_metadata?.full_name ?? credentials.email.split('@')[0],
          level: s.user.user_metadata?.academic_level,
        }
      : undefined;

    return {
      access_token: s.access_token ?? '',
      refresh_token: s.refresh_token,
      token_type: s.token_type,
      expires_in: s.expires_in,
      user,
    };
  },

  register: async (params: RegisterParams): Promise<AuthSession> => {
    const res = await request<AuthSessionResponse>(
      '/api/auth/register',
      {
        method: 'POST',
        body: JSON.stringify(params),
      },
      false,
    );

    const s = res.session;
    const user: AuthUser | undefined = s.user?.id
      ? {
          id: s.user.id,
          email: s.user.email ?? params.email,
          name: s.user.user_metadata?.full_name ?? params.name,
          level: s.user.user_metadata?.academic_level ?? params.level,
        }
      : undefined;

    return {
      access_token: s.access_token ?? '',
      refresh_token: s.refresh_token,
      token_type: s.token_type,
      expires_in: s.expires_in,
      user,
    };
  },

  forgotPassword: async (params: ForgotPasswordParams): Promise<{ status: string }> => {
    return request<{ status: string }>(
      '/api/auth/forgot',
      {
        method: 'POST',
        body: JSON.stringify(params),
      },
      false,
    );
  },

  logout: async (): Promise<void> => {
    try {
      await request<{ status: string }>(
        '/api/auth/logout',
        { method: 'POST' },
        true,
      );
    } catch {
      // Ignore network error on logout
    } finally {
      await clearSession();
    }
  },
};

export interface MaterialItem {
  id: string;
  user_id: string;
  title: string;
  subject_id?: string;
  material_type: string;
  processing_status: 'pending' | 'processing' | 'ready' | 'failed';
  version_hash?: string | null;
  storage_path?: string | null;
  extracted_text?: string | null;
  processing_error?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateMaterialParams {
  title: string;
  fileType: 'pdf' | 'image' | 'text' | 'doc';
  fileName?: string;
  subject?: string;
  content?: string;
}

export interface UploadBinaryParams {
  fileName: string;
  mimeType?: string;
  dataBase64: string;
}

export const materialsApi = {
  list: async (): Promise<MaterialItem[]> => {
    const res = await request<{ materials: MaterialItem[] }>('/api/materials', { method: 'GET' });
    return res.materials;
  },
  get: async (id: string): Promise<MaterialItem> => {
    const res = await request<{ material: MaterialItem }>(`/api/materials/${id}`, { method: 'GET' });
    return res.material;
  },
  create: async (params: CreateMaterialParams): Promise<MaterialItem> => {
    const res = await request<{ material: MaterialItem }>('/api/materials', {
      method: 'POST',
      body: JSON.stringify(params),
    });
    return res.material;
  },
  uploadBinary: async (id: string, params: UploadBinaryParams): Promise<MaterialItem> => {
    const res = await request<{ material: MaterialItem }>(`/api/materials/${id}/upload`, {
      method: 'POST',
      body: JSON.stringify(params),
    });
    return res.material;
  },
  getUploadUrl: async (id: string, fileName: string): Promise<{ uploadUrl: string; storagePath: string }> => {
    return request<{ uploadUrl: string; storagePath: string }>(`/api/materials/${id}/upload-url`, {
      method: 'POST',
      body: JSON.stringify({ fileName }),
    });
  },
  getDownloadUrl: async (id: string): Promise<{ downloadUrl: string; expiresIn: number }> => {
    return request<{ downloadUrl: string; expiresIn: number }>(`/api/materials/${id}/download-url`, {
      method: 'GET',
    });
  },
  process: async (id: string): Promise<MaterialItem> => {
    const res = await request<{ material: MaterialItem }>(`/api/materials/${id}/process`, {
      method: 'POST',
    });
    return res.material;
  },
  delete: async (id: string): Promise<void> => {
    await request<void>(`/api/materials/${id}`, {
      method: 'DELETE',
    });
  },
};

export const agentApi = {
  createAudioTranscript: (requestText: string, materialIds: string[]) =>
    request<AudioTranscriptRecord>('/api/audio/transcript', {
      method: 'POST',
      body: JSON.stringify({ requestText, materialIds }),
    }),
  reviseAudioTranscript: (id: string, transcript: string) =>
    request<AudioTranscriptRecord>(`/api/audio/transcript/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ transcript }),
    }),
  approveAudioTranscript: (id: string) =>
    request<AudioTranscriptRecord>(`/api/audio/transcript/${id}/approve`, { method: 'POST' }),
  generateAudio: (transcriptId: string, voiceId?: string, language?: string) =>
    request<AudioGenerationRecord>('/api/audio/generate', {
      method: 'POST',
      body: JSON.stringify({ transcriptId, voiceId, language }),
    }),
};

export type AudioGenerationRecord = {
  id: string;
  transcript_id: string;
  audio_status: 'pending' | 'completed' | 'failed';
  playback_url?: string | null;
  duration_seconds?: number | null;
  error_code?: string | null;
  error_message?: string | null;
};

export type AudioTranscriptRecord = {
  id: string;
  request_text: string;
  transcript: string;
  transcript_status: 'draft' | 'approved';
  material_ids: string[];
  material_version_hashes: string[];
  source_references: Array<{ materialId: string; materialVersionHash: string; title: string; excerpt: string }>;
  revision: number;
  created_at: string;
  updated_at: string;
};

export type TutorMessage = { id: string; role: 'user' | 'assistant'; content: string };
export type TutorChatRequest = { message: string; materialIds: string[]; materialVersionHashes?: string[] };
export type TutorChatResponse = { content: string; sourceReferences: Array<{ materialId: string; materialVersionHash: string; title: string; excerpt: string }>; limitations: string[]; status: string; requestId: string };

export const tutorApi = {
  sendMessage: async (req: TutorChatRequest): Promise<TutorChatResponse> => {
    return request<TutorChatResponse>('/api/tutor/chat', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  },
};

export type QuizQuestion = { id: string; question: string; options: string[]; difficulty: 'easy' | 'medium' | 'hard' };
export type QuizGenerationResponse = { quizId: string; subject: string; topic: string; difficulty: 'easy' | 'medium' | 'hard'; questions: QuizQuestion[]; sourceReferences: Array<{ materialId: string; materialVersionHash: string; title: string; excerpt: string }>; status: string };
export type QuizSubmissionResponse = { quizId: string; score: number; total: number; percentage: number; recommendedDifficulty: 'easy' | 'medium' | 'hard'; status: string };

export type QuizReviewResponse = {
  quizId: string;
  subject: string;
  topic: string;
  difficulty: string;
  score: number;
  total: number;
  percentage: number;
  submittedAt: string;
  questions: Array<{
    id: string;
    question: string;
    options: string[];
    correctAnswer: string;
    userAnswer: string | null;
    isCorrect: boolean;
    explanation: string;
  }>;
};

export const quizApi = {
  generate: async (params: { subject: string; topic: string; materialIds: string[]; difficulty?: 'easy' | 'medium' | 'hard'; questionCount?: number }): Promise<QuizGenerationResponse> =>
    request<QuizGenerationResponse>('/api/quiz/generate', { method: 'POST', body: JSON.stringify(params) }),
  submit: async (quizId: string, answers: Array<{ questionId: string; answer: string }>): Promise<QuizSubmissionResponse> =>
    request<QuizSubmissionResponse>('/api/quiz/submit', { method: 'POST', body: JSON.stringify({ quizId, answers }) }),
  explain: async (quizId: string, questionId: string): Promise<{ questionId: string; explanation: string; correctAnswer: string; sourceReferences: unknown[]; status: string }> =>
    request('/api/quiz/explain', { method: 'POST', body: JSON.stringify({ quizId, questionId }) }),
  review: async (quizId: string): Promise<QuizReviewResponse> =>
    request<QuizReviewResponse>(`/api/quiz/${encodeURIComponent(quizId)}/review`, { method: 'GET' }),
};

export type LearningProfile = {
  strengths: Array<{ subject: string; topic: string; percentage: number; attempts: number; confidence: string }>;
  weakTopics: Array<{ subject: string; topic: string; percentage: number; attempts: number; confidence: string }>;
  progress: Array<{ subject: string; topic: string; percentage: number; attempts: number; confidence: string; latestActivityAt?: string }>;
  recommendations: Array<{ topic: string; reason: string; action: string }>;
  evidenceReferences: Array<{ quizId: string; subject: string; topic: string; score?: number; total?: number; percentage?: number; createdAt?: string }>;
  recentQuizzes?: Array<{ quizId: string; subject: string; topic: string; score: number; total: number; percentage: number; createdAt: string }>;
  subjectMastery?: Array<{ subject: string; percentage: number; topicsCount: number; quizzesCount: number }>;
  overallMastery?: number;
  streakDays?: number;
  totalQuizzes?: number;
  status: string;
};
export const profileApi = { get: async (): Promise<LearningProfile> => request<LearningProfile>('/api/profile', { method: 'GET' }) };

export const studyApi = {
  saveProfile: (body: { displayName: string; learningSubjects: string[]; teachingSubjects: string[]; availability: string[]; discoverable: boolean }) => request('/api/study/profile', { method: 'POST', body: JSON.stringify(body) }),
  findMatch: (subject: string) => request('/api/study/match', { method: 'POST', body: JSON.stringify({ subject }) }),
  createGroup: (body: { name: string; subject: string; memberIds?: string[] }) => request('/api/study/groups', { method: 'POST', body: JSON.stringify(body) }),
  messages: (groupId: string) => request<{ messages: Array<{ id: string; group_id: string; user_id: string; body: string; created_at: string }> }>(`/api/study/groups/${groupId}/messages`, { method: 'GET' }),
  sendMessage: (groupId: string, body: string) => request(`/api/study/groups/${groupId}/messages`, { method: 'POST', body: JSON.stringify({ body }) }),
  weeklyQuiz: (groupId: string, questionCount = 5) => request(`/api/study/groups/${groupId}/weekly-quiz`, { method: 'POST', body: JSON.stringify({ questionCount }) }),
  rescue: (body: { examDate: string; subjects: Array<{ subject: string; materialIds: string[] }>; availableMinutes: number }) => request('/api/study/rescue', { method: 'POST', body: JSON.stringify(body) }),
  quest: (body: { subject: string; materialIds: string[] }) => request('/api/study/quest', { method: 'POST', body: JSON.stringify(body) }),
};

export const notificationApi = {
  getPreferences: () => request('/api/notifications/preferences', { method: 'GET' }),
  savePreferences: (body: { pushEnabled: boolean; dailyRemindersEnabled: boolean; reminderTime?: string | null; timezone: string }) => request('/api/notifications/preferences', { method: 'PUT', body: JSON.stringify(body) }),
  registerDeviceToken: (body: { token: string; platform: 'ios' | 'android' | 'web' }) => request('/api/notifications/device-tokens', { method: 'POST', body: JSON.stringify(body) }),
  removeDeviceToken: (token: string) => request('/api/notifications/device-tokens', { method: 'DELETE', body: JSON.stringify({ token }) }),
  listReminders: () => request('/api/notifications/reminders', { method: 'GET' }),
  createReminder: (body: { title: string; body: string; scheduledFor: string; timezone: string }) => request('/api/notifications/reminders', { method: 'POST', body: JSON.stringify(body) }),
  cancelReminder: (id: string) => request(`/api/notifications/reminders/${id}`, { method: 'DELETE' }),
};

export type WhiteboardDocument = { id: string; group_id: string; title: string; content: string; revision: number; updated_by?: string | null; updated_at: string };
export type WhiteboardGroup = { id: string; name: string; created_by: string; study_group_id?: string | null; created_at: string };
export type WhiteboardMessage = { id: string; group_id: string; user_id: string; body: string; created_at: string };
export type WhiteboardSourceReference = { materialId: string; materialVersionHash: string; title: string; excerpt: string; start: number; end: number };
export const whiteboardApi = {
  groups: () => request<{ groups: WhiteboardGroup[] }>('/api/whiteboard/groups', { method: 'GET' }),
  studyGroups: () => request<{ groups: Array<{ id: string; name: string; subject: string }> }>('/api/whiteboard/study-groups', { method: 'GET' }),
  createGroup: (body: { name: string; memberIds?: string[]; studyGroupId?: string }) => request<{ group: WhiteboardGroup & { document: WhiteboardDocument } }>('/api/whiteboard/groups', { method: 'POST', body: JSON.stringify(body) }),
  deleteGroup: (id: string) => request<void>(`/api/whiteboard/groups/${id}`, { method: 'DELETE' }),
  get: (id: string) => request<{ document: WhiteboardDocument; members: Array<{ user_id: string; role: string }>; messages: WhiteboardMessage[] }>(`/api/whiteboard/groups/${id}`, { method: 'GET' }),
  history: (id: string) => request<{ revisions: Array<{ id: string; revision: number; content: string; edited_by: string; created_at: string }> }>(`/api/whiteboard/groups/${id}/history`, { method: 'GET' }),
  sendMessage: (id: string, body: string) => request<{ message: WhiteboardMessage }>(`/api/whiteboard/groups/${id}/messages`, { method: 'POST', body: JSON.stringify({ body }) }),
  save: (id: string, input: { title: string; content: string; expectedRevision: number }) => request<{ document: WhiteboardDocument }>(`/api/whiteboard/groups/${id}/document`, { method: 'PUT', body: JSON.stringify(input) }),
  ask: (id: string, question: string, materialIds: string[]) => request<{ answer: string; sourceReferences: WhiteboardSourceReference[]; documentRevision: number; limitations: string[] }>(`/api/whiteboard/groups/${id}/ask`, { method: 'POST', body: JSON.stringify({ question, materialIds }) }),
  proposeEdit: (id: string, instruction: string, materialIds: string[]) => request<{ proposedContent: string; title: string; expectedRevision: number; sourceReferences: WhiteboardSourceReference[]; limitations: string[]; status: 'pending_acceptance' }>(`/api/whiteboard/groups/${id}/propose-edit`, { method: 'POST', body: JSON.stringify({ instruction, materialIds }) }),
  acceptEdit: (id: string, input: { title: string; content: string; expectedRevision: number; sourceReferences: Array<{ materialId: string; materialVersionHash: string }> }) => request<{ document: WhiteboardDocument; sourceReferences: WhiteboardSourceReference[] }>(`/api/whiteboard/groups/${id}/accept-edit`, { method: 'POST', body: JSON.stringify(input) }),
};
