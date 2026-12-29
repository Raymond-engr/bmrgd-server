import express, { Application, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import YAML from 'yamljs';
import compression from 'compression';
import serveDocuments from './middleware/serveDocuments';
import routes from './routes/index';
import errorHandler from './middleware/errorHandler';
import notFound from './middleware/notFound';
import {
  corsOptions,
  helmetOptions,
  rateLimitOptions,
} from './utils/securityConfig';
import logger from './utils/logger';
import path from 'path';

const getStaticUploadsPath = (): string => {
  if (process.env.NODE_ENV === 'production') {
    return path.join(__dirname, 'uploads');
  } else {
    return path.join(__dirname, 'uploads');
  }
};

const swaggerDocument: any = YAML.load('./swagger.yaml');

const app: Application = express();

// Reset and invitation links carry a secret that must not reach the logs
const redact = (url: string) => url.replace(/[0-9a-f]{64}/gi, '[token]');
morgan.token('url', (req: Request) => redact(req.originalUrl || req.url));

app.set('trust proxy', 1);

app.use(compression());
app.use(helmet(helmetOptions));
app.use(cors(corsOptions));
app.use(rateLimit(rateLimitOptions));
app.use(cookieParser());
app.use(
  morgan('combined', {
    stream: {
      write: (message: string) => {
        logger.info(message.trim());
      },
    },
  })
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use((req: Request, res: Response, next: NextFunction) => {
  logger.info(`${req.method} ${redact(req.url)}`);
  next();
});

// Word files are cleaned of hidden names on the way out
app.use('/uploads/documents', serveDocuments);

// The site and dashboards are on other origins and show these files
app.use(
  '/uploads',
  express.static(getStaticUploadsPath(), {
    setHeaders: (res) =>
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'),
  })
);

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));
app.use('/api/v1', routes);

app.use(notFound);
app.use(errorHandler);

export default app;
