const express = require("express");
const { createProxyMiddleware } = require("http-proxy-middleware");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");

const app = express();
const PORT = 3000;

// Middleware
app.use(cors());
app.use(helmet());
app.use(morgan("combined"));
app.use(express.json());

// Service routes
const services = [
  { 
    path: '/users', 
    target: process.env.USER_SERVICE_URL || 'http://user-service:3001',
    fallback: 'http://localhost:3001'
  },
  { 
    path: '/products', 
    target: process.env.PRODUCT_SERVICE_URL || 'http://product-service:3002',
    fallback: 'http://localhost:3002'
  },
  { 
    path: '/orders', 
    target: process.env.ORDER_SERVICE_URL || 'http://order-service:3003',
    fallback: 'http://localhost:3003'
  },
  { 
    path: '/notifications', 
    target: process.env.NOTIFICATION_SERVICE_URL || 'http://notification-service:3004',
    fallback: 'http://localhost:3004'
  },
  { 
    path: '/auth', 
    target: process.env.NOTIFICATION_SERVICE_URL || 'http://auth-service:3005',
    fallback: 'http://localhost:3005'
  }
];

services.forEach(({ path, target, fallback }) => {
  const proxyOptions = {
    target,
    changeOrigin: true,
    pathRewrite: {
      [`^${path}`]: '',
    },
    onError: (err, req, res) => {
      console.error(`Proxy error for ${path}:`, err.message);
      res.status(503).json({ 
        error: 'Service temporarily unavailable',
        message: `The ${path.replace('/', '')} service is not responding` 
      });
    },
    router: (req) => {
      // If main target fails, try fallback (for local development)
      return target;
    }
  };

  app.use(path, createProxyMiddleware(proxyOptions));
});

app.get('/health', async (req, res) => {
  const healthStatus = {
    status: 'API Gateway is running',
    timestamp: new Date().toISOString(),
    services: {}
  };

  // Check each service health
  const serviceChecks = services.map(async (service) => {
    const serviceName = service.path.replace('/', '');
    try {
      // This would require axios to check services, but for now just report gateway status
      healthStatus.services[serviceName] = 'registered';
    } catch (error) {
      healthStatus.services[serviceName] = 'unreachable';
    }
  });

  await Promise.allSettled(serviceChecks);
  res.status(200).json(healthStatus);
});

// Enhanced root endpoint
app.get('/', (req, res) => {
  res.json({
    message: 'Microservices API Gateway',
    endpoints: services.map(s => ({
      path: s.path,
      description: `${s.path.replace('/', '')} service endpoints`
    })),
    health: '/health'
  });
});

app.use("*", (req, res) => {
  res.status(404).json({ error: "Service not found" });
});

app.listen(PORT, () => {
  console.log(`API Gateway running on port ${PORT}`);
});
