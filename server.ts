import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { createApiGatewayRouter } from './server/gateway.ts';
import { eventBus } from './server/core/eventBus.ts';
import { virtualOfficeService } from './server/services/virtual-office/officeService.ts';

async function startServer() {
  const app = express();
  const PORT = parseInt(process.env.PORT || '3000', 10) || 3000;

  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));

  // Mount PressPilot AI Microservices API Gateway
  app.use('/api/v1', createApiGatewayRouter());

  // Create HTTP server so WebSocket (/ws/events) shares port 3000 seamlessly
  const httpServer = http.createServer(app);
  eventBus.attach(httpServer, (workspaceId) => virtualOfficeService.getAgents(workspaceId));

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`PressPilot AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PressPilot AI server:', err);
  process.exit(1);
});
