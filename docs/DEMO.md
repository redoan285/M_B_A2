# Five-minute demo and acceptance checklist

Start MongoDB as a replica set, configure `.env`, run `npm run db:push` and `npm run dev`. Use Postman plus two Socket.IO clients (for example, the Socket.IO client tool or a small `socket.io-client` script).

1. **Auth (30–45 sec):** Register Alice and Bob, log each in, copy the JWTs, and call `GET /api/auth/me`. Point out that the returned profile has no password field.
2. **Group (30–45 sec):** Alice creates a group, records the ID and invite code, then lists the group. Bob joins with the invite code. Show the new membership and system join message.
3. **Live chat (45–60 sec):** Connect both clients with their own JWT. Have both join the group and send messages from Alice and Bob. Show both receive persisted `message:new` events, then fetch history over REST.
4. **Security/roles (45–60 sec):** Try an invalid-token connection, a non-member's `group:join`, an empty/oversized message, and a non-admin rename. Each should be rejected without crashing the server. Show that the admin cannot leave; transfer admin and then leave successfully.
5. **Presence/typing/removal (45–60 sec):** Start/stop typing and inspect `typing:update`. Open two sockets as one user, close one and verify online remains; close the last and verify offline. Remove a member and verify their sockets receive `member:removed` and cannot continue sending.

## Checklist

- [ ] Registration/login; bcrypt password hashes; JWT on REST and Socket.IO.
- [ ] Group creation, invite-code join, group listing/details.
- [ ] Rename/delete/remove restricted to admin; admin transfer and admin leave protection.
- [ ] Group-only real-time messages are persisted before broadcast.
- [ ] History includes 20 messages per page or fewer and accepts `nextCursor`.
- [ ] Typing start/stop reach other members, not the sender.
- [ ] Presence remains online while any of the user's sockets are connected.
- [ ] Join, leave, and removal produce persisted system messages.
- [ ] Every Socket.IO client event acknowledges success or failure.
- [ ] README, `.env.example`, API docs, and demo instructions are present.

Automated checks: `npm test` and `npm run build`.
