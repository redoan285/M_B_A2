# M_B_A2 — Socket.IO Group Chat Backend

A real-time group chat API built for the **MERN Backend, Batch 2 — Socket.io Assignment**. It uses Node.js, Express, TypeScript, Socket.IO, MongoDB and Prisma ORM 6. There is no frontend; connect with Postman, an API client, or `socket.io-client`.

## Features

- Register/login with bcrypt-hashed passwords and seven-day JWTs.
- Create groups, invite members with unique invite codes, view memberships, leave groups, rename/delete groups, transfer admin and remove members.
- JWT-protected Socket.IO with per-group rooms, member-checked joins/sends/typing events, message persistence and group-scoped delivery.
- Cursor-based message history (20 messages per request maximum).
- Typing updates, system messages for join/leave/removal, and presence that remains online until the user's final socket connection closes.
- Input validation, request size limit, Helmet, CORS configuration and consistent JSON errors.
- **Bonus:** Edit and delete your own messages in real time (`message:edit`, `message:delete`, `message:edited`, `message:deleted`), read receipts (`message:read`, `read:update`).

## Requirements

- Node.js 20 or newer (tested with Node.js 22).
- MongoDB Atlas or MongoDB configured as a **replica set**. Prisma 6's MongoDB connector requires a replica set, including for local development.
- npm.

## Setup

```bash
git clone https://github.com/redoan285/M_B_A2.git
cd M_B_A2
npm install
cp .env.example .env
```

Edit `.env` with your MongoDB connection string, a unique JWT secret (32+ characters), and allowed frontend origin(s). Never commit `.env`.

```env
DATABASE_URL="mongodb+srv://USER:PASSWORD@CLUSTER/DB?retryWrites=true&w=majority"
JWT_SECRET="use-a-long-random-secret-of-at-least-32-characters"
PORT=4000
CLIENT_ORIGIN="http://localhost:3000"
```

Create the collections/indexes and generated Prisma client, then start the server:

```bash
npm run db:push
npm run dev
```

The API listens on `http://localhost:4000`; `GET /health` is a public health check. For a production build, run `npm run build && npm start`.

## Authentication

Register using `POST /api/auth/register`, then log in using `POST /api/auth/login`. Login returns a JWT. For every other REST route, include:

```http
Authorization: Bearer <token>
```

Socket.IO clients pass the same token in the handshake:

```ts
const socket = io('http://localhost:4000', { auth: { token } });
```

## REST API

All endpoints except register and login require JWT authentication. Full request/response examples and the socket event contract are in [`docs/API.md`](docs/API.md).

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/register` | Create account |
| POST | `/api/auth/login` | Log in and receive JWT |
| GET | `/api/auth/me` | Current profile |
| POST | `/api/groups` | Create group; creator becomes admin |
| GET | `/api/groups` | List my groups |
| GET | `/api/groups/:groupId` | Group details and members |
| POST | `/api/groups/join` | Join via `{ "inviteCode": "..." }` |
| PATCH | `/api/groups/:groupId` | Rename (admin only) |
| DELETE | `/api/groups/:groupId` | Delete (admin only) |
| POST | `/api/groups/:groupId/leave` | Leave; current admin must transfer or delete first |
| PATCH | `/api/groups/:groupId/admin` | Transfer admin with `{ "userId": "..." }` |
| DELETE | `/api/groups/:groupId/members/:userId` | Remove a member (admin only) |
| GET | `/api/groups/:groupId/messages?cursor=<messageId>&limit=20` | Member-only history, newest first |

## Socket.IO events

Every client-to-server event responds through an optional acknowledgement callback shaped as `{ success: true, data? }` or `{ success: false, message }`.

| Event | Direction | Payload | Description |
|---|---|---|---|
| `group:join` | client → server | `groupId` | Verifies membership, then joins the room |
| `group:leave` | client → server | `groupId` | Leaves this socket's room; does not change membership |
| `message:send` | client → server | `{ groupId, content }` | Validates member and content, saves and broadcasts |
| `message:new` | server → group | saved message | New text or system message |
| `typing:start` | client → server | `groupId` | Notifies other room members |
| `typing:stop` | client → server | `groupId` | Clears typing state for other members |
| `typing:update` | server → group except sender | `{ groupId, userId, isTyping }` | Typing state |
| `presence:update` | server → group | `{ userId, isOnline, lastSeen }` | Online/offline transitions |
| `member:removed` | server → removed user's sockets | `{ groupId, userId }` | Immediate removal notification |
| `group:membership-removed` | server → leaving user's sockets | `{ groupId }` | The user left through the REST API |
| `message:edit` | client → server | `{ groupId, messageId, content }` | Edits own message; broadcasts `message:edited` |
| `message:delete` | client → server | `{ groupId, messageId }` | Deletes own message; broadcasts `message:deleted` |
| `message:edited` | server → group | `{ messageId, groupId, content, editedAt, senderId }` | Edited message notification |
| `message:deleted` | server → group | `{ messageId, groupId, senderId }` | Deleted message notification |
| `message:read` | client → server | `{ messageId }` | Marks a message as read; broadcasts `read:update` |
| `read:update` | server → group | `{ messageId, userId, groupId }` | Read receipt notification |

On connect, a user is joined to each current member group. Presence is keyed by user ID and counts open sockets, so closing one tab does not mark a user offline while another remains connected. A removed/left user's sockets are removed from that group's room immediately. The in-memory presence tracker is designed for one server process; multi-instance deployments should add a shared Socket.IO adapter and shared presence store.

## Database models

`User`, `Group`, `GroupMember`, and `Message` are defined in [`prisma/schema.prisma`](prisma/schema.prisma). IDs are MongoDB ObjectIds. `GroupMember` has a compound unique constraint for `(groupId, userId)`; messages are indexed by group and creation time. Message types are `TEXT` and `SYSTEM`; roles are `ADMIN` and `MEMBER`.

## Tests and manual demo

```bash
npm test
npm run build
```

A quick two-user demo: register/login two users, create a group with user A, note its invite code, join with user B, connect both clients with their tokens, emit `group:join` for the returned group ID, then send `message:send` from either client and verify both receive `message:new`. Try a non-member join/send, an empty or >1,000-character message, an admin leave, and two simultaneous sockets for one user. See the full submission checklist in [`docs/DEMO.md`](docs/DEMO.md).

## Security notes

- Only password hashes are stored; profile endpoints never expose password hashes.
- Socket identity is derived from verified handshake JWT, never from event payloads.
- Membership is re-checked for every room join, message, and typing event and for every protected group API route.
- Group messages are broadcast only after a successful database write.
- Configure `CLIENT_ORIGIN` to the exact origins of trusted clients in production.
- Keep credentials in local environment variables and rotate any secret that is exposed.

## Submission checklist

- [ ] Public GitHub repository with meaningful commit history
- [ ] `.env.example` committed; real `.env` excluded via `.gitignore`
- [ ] Postman collection: `docs/postman-collection.json`
- [ ] API documentation: `docs/API.md`
- [ ] Demo video (3–5 minutes) showing two or more users chatting
- [ ] All REST routes tested and working
- [ ] All Socket.IO events tested with acknowledgement callbacks
- [ ] TypeScript compiles without errors (`npm run build`)
- [ ] Tests pass (`npm test`)

## License

MIT. See [`LICENSE`](LICENSE).
