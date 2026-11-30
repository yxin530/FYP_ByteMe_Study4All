# AI Study4All

**AI Study4All** is an AI-powered adaptive learning mobile application developed by the **ByteMe** group. It analyzes students' learning performance, identifies their strengths and weaknesses, and delivers personalized explanations, adaptive quizzes, study recommendations, and interactive learning activities based on their own study materials.

The project is aligned with **Sustainable Development Goal 4 (SDG 4): Quality Education**, aiming to make learning more accessible, engaging, and personalized for students.

## Table of Contents

- [Main Workflow](#main-workflow)
  - [Learning Loop](#learning-loop)
  - [End-to-End System Flow](#end-to-end-system-flow)
- [Main Features](#main-features)
- [Technology Stack](#technology-stack)
- [Project Structure](#project-structure)
- [Database Schema](#database-schema)
- [Getting Started](#getting-started)
- [Source-Grounded Learning](#source-grounded-learning)
- [Documentation](#documentation)

## Main Workflow

### Learning Loop

AI Study4All follows a **source-grounded adaptive learning loop**:

```mermaid
flowchart LR
    A["1. Upload / Snap Material"] --> B["2. Extract & Version"]
    B --> C["3. Grounded Retrieval"]
    C --> D["4. AI Learning Agents"]
    D --> E["5. Profile & Recommendations"]
    E -->|"Adapts difficulty & focus"| C
```

1. **Upload / Snap Material**: Students organize subjects/topics and upload text notes, PDFs, or textbook photos.
2. **Extract & Version**: The backend extracts content, generates a deterministic version hash, and indexes passages in Supabase.
3. **Grounded Retrieval**: Learning requests retrieve relevant passages from the student's own ready materials. If no supporting material is found, the system declines to guess and asks for material.
4. **AI Learning Agents**: Grounded passages power the **Tutor**, **Adaptive Quiz** (including *"Why Did I Get This Wrong?"*), **Audio Learning** (transcript review before ElevenLabs TTS), **Learning Quest**, **Study Rescue**, and **Collaborative Whiteboard**.
5. **Profile & Recommendations**: Quiz outcomes update the student's **AI Learning Profile**, adjusting future quiz difficulty and generating targeted study recommendations.

### End-to-End System Flow

```mermaid
flowchart TD
    Mobile["Mobile App (React Native / Expo)"] -->|"HTTPS + Bearer Token"| API["Node.js / Express API"]
    API -->|"Verify JWT & Scope"| Auth["Supabase Auth & PostgreSQL (RLS)"]
    API -->|"Store Files & Audio"| Storage["Supabase Storage"]
    API -->|"Retrieve Ready Passages"| Retrieval["Material Retrieval Service"]
    Retrieval --> Auth
    API -->|"Grounded Context + Prompt"| Agents["AI Orchestrator & Agents"]
    Agents -->|"Generate Explanations / Quizzes / Plans"| LLM["Gemini LLM API"]
    Agents -->|"Approved Transcript -> Audio"| TTS["ElevenLabs TTS"]
    TTS -->|"Upload & Signed Playback URL"| Storage
    API -->|"Study Reminders"| FCM["Firebase Cloud Messaging"]
    FCM -->|"Push Notification"| Mobile
```

## Main Features

- **User Registration & Authentication**
- **Subject & Topic Management**
- **AI Learning Profile** to identify individual learning patterns, strengths, and weaknesses
- **Snap/Upload-to-Learn** for extracting and learning from uploaded learning materials
- **AI Learning Assistant** for material-grounded explanations of difficult topics
- **Adaptive AI Quiz** that dynamically adjusts question difficulty according to performance
- **“Why Did I Get This Wrong?”** feature to explain incorrect answers
- **AI Study Group Match** to match students with suitable study partners or groups based on subjects, learning needs, weak topics, study preferences, and availability
- **AI Learning Quest** for gamified learning activities
- **AI Study Rescue** for creating short-term study plans before examinations
- **Personalized Study Recommendations**
- **Audio Learning** with transcript review and text-to-speech
- **Live Sync Collaborative Whiteboard** with group chat, shared notes, and grounded AI assistance
- **Learning Progress Dashboard**, quiz history and performance analysis, and study reminders & notifications

## Technology Stack

- **Mobile**: React Native, TypeScript, and Expo Router
- **Backend**: Node.js and Express.js
- **Database, Auth & Storage**: Supabase Auth, PostgreSQL, and Supabase Storage
- **AI & Speech**: Gemini LLM API (server-side) and ElevenLabs for text-to-speech
- **Notifications**: Firebase Cloud Messaging

## Project Structure

```text
FYP_ByteMe_Study4All/
├── app/                         # Expo Router mobile screens & navigation
│   ├── (auth)/                  # Login, registration, and password reset screens
│   ├── (tabs)/                  # Main bottom tabs (Home, Plan, Chat/Whiteboard, Progress, Profile)
│   ├── learn.tsx                # Audio Lesson Studio (transcript review & playback)
│   ├── materials.tsx            # Material library, file/camera/gallery upload & details
│   ├── notifications.tsx        # Reminder preferences & scheduled notifications
│   ├── quiz.tsx                 # Adaptive Practice Quiz & Answer Review
│   └── study-features.tsx       # Study Hub (Study Rescue, Quests, Peer Matching)
├── lib/                         # Shared mobile client utilities
│   ├── api.ts                   # Typed backend API client
│   ├── authContext.tsx          # Auth state & session lifecycle provider
│   ├── notifications.ts         # Expo push notification registration
│   ├── sessionStore.ts          # SecureStore / localStorage session persistence
│   └── theme.ts                 # Shared colors, radii, and shadows
├── server/                      # Node.js / Express backend API & AI services
│   ├── sql/                     # Supabase PostgreSQL schema & RLS migration files
│   ├── scripts/                 # Endpoint & Supabase flow verification scripts
│   ├── src/
│   │   ├── config/              # Environment & provider configuration
│   │   ├── errors/              # Structured API error types
│   │   ├── logging/             # Request/audit logging
│   │   ├── middleware/          # Auth, rate-limiting, validation, and error handling
│   │   ├── routes/              # REST API routes (featureRoutes.ts)
│   │   ├── schemas/             # Zod request/response schemas
│   │   ├── security/            # JWT verification & audit logging
│   │   ├── services/            # Material extraction, retrieval, LLM, quiz, audio, study & whiteboard services
│   │   └── types/               # Shared backend TypeScript types
│   └── test/                    # Backend unit & integration tests
├── test/                        # Mobile client unit tests
└── docs/                        # Architecture, requirements, user manual & agent contracts
```

## Database Schema

AI Study4All uses **Supabase PostgreSQL** with **Row-Level Security (RLS)** enforced across user-owned and group-scoped tables. All schema migrations live in [`server/sql/`](server/sql/).

```mermaid
erDiagram
    AUTH_USERS ||--o{ MATERIALS : uploads
    AUTH_USERS ||--o{ QUIZ_SESSIONS : takes
    QUIZ_SESSIONS ||--|{ QUIZ_QUESTIONS : contains
    QUIZ_QUESTIONS ||--o| QUIZ_ANSWERS : records
    AUTH_USERS ||--o| LEARNING_PROFILES : owns
    AUTH_USERS ||--o{ AUDIO_TRANSCRIPTS : creates
    AUDIO_TRANSCRIPTS ||--o{ AUDIO_GENERATIONS : produces
    AUTH_USERS ||--o| STUDY_PROFILES : publishes
    AUTH_USERS ||--o{ STUDY_RESCUE_PLANS : generates
    AUTH_USERS ||--o{ LEARNING_QUESTS : generates
    STUDY_GROUPS ||--|{ STUDY_GROUP_MEMBERS : has
    STUDY_GROUPS ||--o{ STUDY_GROUP_MESSAGES : contains
    STUDY_GROUPS ||--o{ STUDY_GROUP_MATERIALS : shares
    WHITEBOARD_GROUPS ||--|{ WHITEBOARD_GROUP_MEMBERS : has
    WHITEBOARD_GROUPS ||--|| WHITEBOARD_DOCUMENTS : holds
    WHITEBOARD_DOCUMENTS ||--o{ WHITEBOARD_REVISIONS : tracks
    WHITEBOARD_GROUPS ||--o{ WHITEBOARD_MESSAGES : contains
    AUTH_USERS ||--o| NOTIFICATION_PREFERENCES : configures
    AUTH_USERS ||--o{ DEVICE_TOKENS : registers
    AUTH_USERS ||--o{ STUDY_REMINDERS : schedules
```

| Domain | Tables | SQL Migration |
| :--- | :--- | :--- |
| **Materials** | `materials` | [`phase3_materials.sql`](server/sql/phase3_materials.sql) |
| **Quizzes** | `quiz_sessions`, `quiz_questions`, `quiz_answers` | [`phase5_quizzes.sql`](server/sql/phase5_quizzes.sql) |
| **Learning Analytics** | `learning_profiles` | [`phase6_learning_profiles.sql`](server/sql/phase6_learning_profiles.sql) |
| **Audio Lessons** | `audio_transcripts`, `audio_generations` | [`phase7_audio_transcripts.sql`](server/sql/phase7_audio_transcripts.sql) |
| **Study Hub & Matching** | `study_profiles`, `study_groups`, `study_group_members`, `study_group_messages`, `study_group_materials`, `study_matches`, `study_rescue_plans`, `learning_quests` | [`phase9_study_features.sql`](server/sql/phase9_study_features.sql) |
| **Notifications** | `notification_preferences`, `device_tokens`, `study_reminders` | [`phase10_notifications.sql`](server/sql/phase10_notifications.sql) |
| **Collaborative Whiteboard** | `whiteboard_groups`, `whiteboard_group_members`, `whiteboard_messages`, `whiteboard_documents`, `whiteboard_revisions` | [`phase13_whiteboard.sql`](server/sql/phase13_whiteboard.sql) |

## Getting Started

### Mobile App

The backend is hosted at `https://study4all.onrender.com`, so you do not need to run the backend locally unless you are modifying `server/`.

1. Copy `.env.example` to `.env.local` and set:
   ```env
   EXPO_PUBLIC_API_URL=https://study4all.onrender.com
   ```
2. Install dependencies and start Expo:
   ```bash
   npm install
   npm run start
   ```
   > **Note:** After changing `.env.local`, restart Expo with cache cleared (`npx expo start -c`). On the free Render tier, the first request after 15 minutes of inactivity may take ~30–50 seconds to wake up.

Useful checks:
```bash
npm run typecheck
npm run test:auth
```

### Backend Server (Optional — Local Development)

Only needed if you are developing or testing backend changes locally:

```bash
cd server
npm install
npm run dev
```

## Source-Grounded Learning

Learning responses are designed to use materials supplied or uploaded by the student. The system requests relevant material when the available content is insufficient. Provider credentials and student data belong strictly on the backend.

## Documentation

- [User Manual](docs/USER_MANUAL.md)
- [Agent Documentation](docs/agents/)
