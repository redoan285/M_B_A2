# API and Socket.IO contract

Base URL: `http://localhost:4000`. JSON bodies use `Content-Type: application/json`. Successful responses have `{ "success": true, "data": ... }`; failures have `{ "success": false, "message": "..." }`. Register/login are public; every other REST route requires `Authorization: Bearer <JWT>`.

## Authentication

### `POST /api/auth/register`

```json
{ "name": "Ada", "email": "ada@example.com", "password": "a-strong-password" }
```

Returns `201` and a profile without the password hash. Duplicate email returns `409`. Password length must be 8–128 characters.

### `POST /api/auth/login`

```json
{ "email": "ada@example.com", "password": "a-strong-password" }
```

Returns `{ "token": "...", "user": { "id", "name", "email", "lastSeen" } }`. Invalid credentials return `401`.

### `GET /api/auth/me`

Returns the current user's profile. Password hashes are not included.

## Groups

- `POST /api/groups` — body `{ "name": "Study group" }`; returns the group including its `inviteCode`. Creator is the first `ADMIN` member.
- `GET /api/groups` — lists groups the authenticated user belongs to with member counts and the user's role.
- `GET /api/groups/:groupId` — returns group details and member profiles. A non-member gets `403`.
- `POST /api/groups/join` — body `{ "inviteCode": "..." }`; duplicate membership returns `409`. A successful join stores and broadcasts a `SYSTEM` message.
- `PATCH /api/groups/:groupId` — body `{ "name": "New name" }`; admin only.
- `DELETE /api/groups/:groupId` — admin only; cascading relations remove the group's memberships and messages.
- `POST /api/groups/:groupId/leave` — any member except the current admin. Creates a system message and removes the user's sockets from the group room.
- `PATCH /api/groups/:groupId/admin` — body `{ "userId": "<member ObjectId>" }`; current admin becomes `MEMBER`, selected current member becomes `ADMIN`.
- `DELETE /api/groups/:groupId/members/:userId` — admin only; cannot remove the current admin. The target's sockets leave the group immediately and a system message is stored.

Group IDs and member IDs are 24-character MongoDB ObjectIds. Names are 1–80 characters after trimming.

## Message history

`GET /api/groups/:groupId/messages?cursor=<previous-page-message-id>&limit=20`

The authenticated user must be a member. Pages contain up to 20 messages, newest first. `limit` is clamped to 1–20. The first request omits `cursor`; pass the returned `nextCursor` as the next request's cursor while `hasMore` is true.

```json
{ "success": true, "data": { "messages": [], "nextCursor": null, "hasMore": false } }
```

Each message includes a `sender` object containing its ID and name. `SYSTEM` messages are stored in the same history as `TEXT` messages.

## Socket.IO

Connect to the same host using `socket.io-client` and pass the JWT in `auth.token`:

```js
const socket = io('http://localhost:4000', { auth: { token } });
socket.on('connect_error', (error) => console.error(error.message));
```

The server rejects absent, invalid, and expired tokens. Each client-to-server event accepts a final callback; always inspect its acknowledgement.

```js
socket.emit('group:join', groupId, (ack) => console.log(ack));
socket.emit('message:send', { groupId, content: 'Hello!' }, (ack) => console.log(ack));
socket.emit('typing:start', groupId, (ack) => console.log(ack));
socket.emit('typing:stop', groupId, (ack) => console.log(ack));
socket.emit('group:leave', groupId, (ack) => console.log(ack));

socket.on('message:new', (message) => console.log(message));
socket.on('typing:update', ({ groupId, userId, isTyping }) => {});
socket.on('presence:update', ({ userId, isOnline, lastSeen }) => {});
socket.on('member:removed', ({ groupId, userId }) => {});
socket.on('message:edited', ({ messageId, groupId, content, editedAt, senderId }) => {});
socket.on('message:deleted', ({ messageId, groupId, senderId }) => {});
socket.on('read:update', ({ messageId, userId, groupId }) => {});
```

`group:join` verifies current database membership before adding the socket to the room. A socket may `group:leave` a room without leaving the group. `message:send` accepts `{ groupId, content }`; trimmed content must contain 1–1,000 characters. The saved message is emitted as `message:new` to every online room member, including the sender. Typing updates are emitted to all other sockets in the room. Presence is user-scoped and only changes offline after the last connection disconnects.

## Bonus: message edit, delete, and read receipts

- `message:edit` — payload `{ groupId, messageId, content }`. Validates membership and message ownership (only the sender can edit), updates `content` and sets `editedAt`, then emits `message:edited` to the group.
- `message:delete` — payload `{ groupId, messageId }`. Validates membership and ownership, hard-deletes the message, then emits `message:deleted` to the group.
- `message:read` — payload `{ messageId }`. Creates or updates a `ReadReceipt` for the authenticated user and message, then emits `read:update` to the group.
- `message:edited`, `message:deleted`, `read:update` — server-to-room events carrying the changed message ID and actor info.

## Error status codes

- `400` invalid input or invalid role transition.
- `401` missing/invalid/expired JWT or bad login credentials.
- `403` authenticated user is not a group member or lacks admin privileges.
- `404` missing route, user, group, or invite code.
- `409` duplicate email/group membership.
- `500` unexpected server/database error.
