import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'http';
import { verifyFirebaseIdToken } from './auth.ts';
import type { RealtimeTaskEvent, VirtualOfficeAgentState } from '../../src/types/presspilot.ts';

interface ClientConnection {
  ws: WebSocket;
  userId: string;
  workspaceId: string;
  alive: boolean;
}

class RealtimeEventBus {
  private wss: WebSocketServer | null = null;
  private clients = new Set<ClientConnection>();
  private recentEventsByWorkspace = new Map<string, RealtimeTaskEvent[]>();
  private stateProvider: ((workspaceId: string) => VirtualOfficeAgentState[]) | null = null;

  attach(server: Server, getWorkspaceAgents: (workspaceId: string) => VirtualOfficeAgentState[]) {
    this.stateProvider = getWorkspaceAgents;
    this.wss = new WebSocketServer({ server, path: '/ws/events' });

    this.wss.on('connection', async (ws, req) => {
      try {
        const url = new URL(req.url || '/ws/events', 'http://localhost:3000');
        const token = url.searchParams.get('token') || '';
        const workspaceId = url.searchParams.get('workspaceId') || '';

        if (!token || !workspaceId) {
          ws.close(4001, 'Missing auth token or workspaceId');
          return;
        }

        const user = await verifyFirebaseIdToken(token);
        if (!user.emailVerified) {
          ws.close(4003, 'Email verification required');
          return;
        }

        const conn: ClientConnection = {
          ws,
          userId: user.uid,
          workspaceId,
          alive: true,
        };
        this.clients.add(conn);

        ws.on('pong', () => {
          conn.alive = true;
        });

        ws.on('close', () => {
          this.clients.delete(conn);
        });

        // Send initial synchronized Virtual Office & recent task events snapshot
        const agents = this.stateProvider ? this.stateProvider(workspaceId) : [];
        const events = this.recentEventsByWorkspace.get(workspaceId) || [];
        ws.send(
          JSON.stringify({
            type: 'init',
            workspaceId,
            agents,
            events: events.slice(0, 40),
          })
        );
      } catch {
        ws.close(4001, 'Authentication failed');
      }
    });

    // Heartbeat keep-alive
    setInterval(() => {
      for (const client of this.clients) {
        if (!client.alive) {
          client.ws.terminate();
          this.clients.delete(client);
          continue;
        }
        client.alive = false;
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      }
    }, 30000);
  }

  emitEvent(event: RealtimeTaskEvent, agentsSnapshot?: VirtualOfficeAgentState[]) {
    const list = this.recentEventsByWorkspace.get(event.workspaceId) || [];
    list.unshift(event);
    if (list.length > 80) list.pop();
    this.recentEventsByWorkspace.set(event.workspaceId, list);

    const payload = JSON.stringify({
      type: 'event',
      event,
      agents: agentsSnapshot,
    });

    for (const client of this.clients) {
      if (
        client.workspaceId === event.workspaceId &&
        client.ws.readyState === WebSocket.OPEN
      ) {
        client.ws.send(payload);
      }
    }
  }

  getRecentEvents(workspaceId: string): RealtimeTaskEvent[] {
    return this.recentEventsByWorkspace.get(workspaceId) || [];
  }
}

export const eventBus = new RealtimeEventBus();
