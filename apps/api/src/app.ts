import { Hono } from 'hono';
import { healthRoutes } from './modules/health/routes.ts';

const v1 = new Hono();
v1.route('/health', healthRoutes);

export const app = new Hono();
app.route('/api/v1', v1);
