# SARATHI Voice

> **"Bolo, aur hisaab ho jaye."**

SARATHI Voice is a voice-first AI business assistant designed for small Indian shopkeepers. It allows users to manage their daily business activities using Hindi, Hinglish, or English voice commands.

Users can record sales, expenses, customer credit (udhaar), repayments, and inventory, and get business reports through voice interactions.

## 1. Key Features

- **Voice Assistant:** Supports Hindi, Hinglish, and English voice commands.
- **Sales Management:** Record and track daily sales.
- **Expense Management:** Maintain business expense records.
- **Udhaar Management:** Track customer credit, repayments, and pending balances.
- **Inventory Management:** Manage stock, stock movements, and low-stock alerts.
- **Dashboard:** View important business statistics.
- **Reports:** Generate daily, weekly, and monthly reports.
- **Customer Management:** Maintain customer details and credit history.
- **WhatsApp Reminders:** Generate customer payment reminder links.
- **Confirmation System:** Requires user confirmation before saving any transaction.
- **Undo Functionality:** Reverse recent transactions.
- **Multilingual Interface:** Supports Hindi, Hinglish, and English.

## 2. Architecture

SARATHI Voice follows a client-server architecture.

### Frontend
- React 19
- Vite
- Tailwind CSS
- React Router
- Axios
- Web Speech API for speech recognition and text-to-speech

### Backend
- Node.js
- Express.js 5
- Prisma ORM
- REST APIs
- JWT Authentication
- Zod Validation

### Database and AI
- PostgreSQL
- Groq API for AI-based voice understanding
- Rule-based parser as a fallback when Groq is unavailable

### Voice Processing Workflow

1. User speaks a command.
2. Speech is converted into text.
3. The system processes numbers, dates, and Hindi/Hinglish expressions.
4. AI or the rule-based parser identifies the user's intent.
5. Input is validated and matched with customers or products.
6. A confirmation card is displayed.
7. Data is saved only after explicit user confirmation.
8. The operation is recorded in the database with an audit log.

## 3. Technology Stack

| Category | Technologies |
|---|---|
| Frontend | React, Vite, Tailwind CSS |
| Backend | Node.js, Express.js |
| Database | PostgreSQL |
| ORM | Prisma |
| AI Integration | Groq API |
| Authentication | JWT, bcryptjs |
| Validation | Zod |
| Voice | Web Speech API |
| Testing | Vitest, Supertest |
| Tools | Git, GitHub, Docker |

## 4. Project Structure

```text
sarathi-voice/
│
├── client/
│   ├── public/
│   └── src/
│       ├── components/
│       ├── pages/
│       ├── layouts/
│       ├── hooks/
│       ├── services/
│       ├── context/
│       ├── utils/
│       └── i18n/
│
├── server/
│   ├── prisma/
│   └── src/
│       ├── config/
│       ├── routes/
│       ├── middleware/
│       ├── services/
│       ├── validators/
│       ├── utils/
│       └── ai/
│
├── docker-compose.yml
├── scripts/
├── docs/
└── README.md
```

## 5. Installation and Setup

### Prerequisites
- Node.js 20+
- npm 10+
- PostgreSQL 14+
- Git

### Clone the Repository

```bash
git clone <https://github.com/vermayashi2006-maker/sarathi-voice/tree/main/Sarathi-Voice-ai-main>
cd sarathi-voice
```

### Backend Setup

```bash
cd server
npm install
```

Create a `.env` file using `.env.example` and configure the database URL, JWT secrets, and optional Groq API credentials.

```bash
npx prisma generate
npx prisma migrate dev --name init
npm run db:seed
npm run dev
```

Backend runs at `http://localhost:4000`.

### Frontend Setup

Open another terminal:

```bash
cd client
npm install
npm run dev
```

Frontend runs at `http://localhost:5173`.

### Docker Setup

Alternatively, run the complete application using:

```bash
docker compose up --build
```

Open `http://localhost:5173`.

## 6. Security Features

- JWT-based authentication.
- Password hashing using bcryptjs.
- Input validation using Zod.
- Business-level data isolation.
- Secure API access and CORS configuration.
- Explicit confirmation before saving transactions.
- Duplicate transaction protection.
- Transaction expiry and undo functionality.
- Server-side protection of Groq API credentials.

## 7. Future Enhancements

- Support for additional Indian languages.
- Improved real-world voice recognition accuracy.
- Email integration for password recovery.
- Bill and receipt generation.
- Recurring expense reminders.
- Multi-user access for businesses.

## 8. Team Details

### Yashi Verma

**Role:** Frontend Development

**Education:** B.Tech – Computer Science and Engineering  
ABES Institute of Technology (2024–2028)

**Technical Skills:**
- Programming: Java, Python, C, JavaScript
- Frontend: React.js, HTML, CSS
- Backend: Node.js, Express.js, FastAPI
- Databases: MySQL, PostgreSQL, SQLite
- Tools: Git, GitHub, VS Code
- Concepts: REST APIs, API Integration, Object-Oriented Programming

**Profiles:**
- GitHub: https://github.com/vermayashi2006-maker
- LinkedIn: https://www.linkedin.com/in/yashi-verma-5b1731363
- LeetCode: https://leetcode.com/u/YashiVerma2006/

---

**SARATHI Voice – Making everyday business management easier through voice and AI.**