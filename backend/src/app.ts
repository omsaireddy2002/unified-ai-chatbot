
import express from 'express';
import cors from 'cors';
import healthRoutes from './routes/health.routes.js';
import chatRoutes from './routes/chat.routes.js';

const app = express();

// Middleware
app.use(cors({
  origin: 'http://localhost:4200',
}));

app.use(express.json());

// API routes
app.use('/api/health', healthRoutes);

app.use('/api/chat', chatRoutes);


export default app;
