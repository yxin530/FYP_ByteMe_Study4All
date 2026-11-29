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
app/       Mobile screens and navigation
lib/       Shared mobile utilities and API helpers
server/    Backend API and agent services
test/      Mobile client unit tests
docs/      Requirements, architecture, development, and user documentation
```

## Getting Started

### Mobile App

```bash
npm install
npm run start
npm run typecheck
npm run test:auth
```

### Backend Server

```bash
cd server
npm install
npm run dev
```

## Source-Grounded Learning

Learning responses are designed to use materials supplied or uploaded by the student. The system requests relevant material when the available content is insufficient. Provider credentials and student data belong strictly on the backend.

## Documentation

- [System Architecture](docs/ARCHITECTURE.md)
- [Requirements](docs/REQUIREMENTS.md)
- [Development Guide](docs/DEVELOPMENT.md)
- [User Manual](docs/USER_MANUAL.md)
- [Agent Documentation](docs/agents/)
