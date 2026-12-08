import type { Server } from 'socket.io';

export let io: Server | undefined;
export function setSocketServer(server: Server): void { io = server; }
export function userRoom(userId: string): string { return `user:${userId}`; }
export type Ack = (response: { success: true; data?: unknown } | { success: false; message: string }) => void;
