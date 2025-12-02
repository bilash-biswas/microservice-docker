const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');

const User = require('./models/User');
const { authenticateToken, generateTokens } = require('./middleware/auth');
const { registerValidation, loginValidation, refreshTokenValidation } = require('./validation/authValidation');
const redis = require('./config/redis');

const app = express();
const PORT = 3005;

// Middleware
app.use(cors());
app.use(helmet());
app.use(morgan('combined'));
app.use(express.json());

// Rate limiting
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // Limit each IP to 5 requests per windowMs
  message: 'Too many authentication attempts, please try again later'
});

// Connect to MongoDB
mongoose.connect('mongodb://admin:password@mongodb:27017/auth?authSource=admin', {
  useNewUrlParser: true,
  useUnifiedTopology: true,
});

// Routes
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'Auth Service is running' });
});

// Register
app.post('/register', authLimiter, async (req, res) => {
  try {
    // Validate request
    const { error } = registerValidation.validate(req.body);
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    const { name, email, password, role } = req.body;

    // Check if user exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ error: 'User already exists' });
    }

    // Create user
    const user = new User({ name, email, password, role });
    await user.save();

    // Generate tokens
    const tokens = generateTokens(user);

    // Store refresh token in Redis with expiry
    await redis.setEx(`refresh:${user._id}`, 7 * 24 * 60 * 60, tokens.refreshToken);

    // Remove password from response
    const userResponse = user.toObject();
    delete userResponse.password;
    delete userResponse.refreshToken;

    res.status(201).json({
      message: 'User registered successfully',
      user: userResponse,
      ...tokens
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Login
app.post('/login', authLimiter, async (req, res) => {
  try {
    // Validate request
    const { error } = loginValidation.validate(req.body);
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    const { email, password } = req.body;

    // Find user
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Check password
    const isPasswordValid = await user.comparePassword(password);
    if (!isPasswordValid) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Generate tokens
    const tokens = generateTokens(user);

    // Store refresh token in Redis
    await redis.setEx(`refresh:${user._id}`, 7 * 24 * 60 * 60, tokens.refreshToken);

    // Remove password from response
    const userResponse = user.toObject();
    delete userResponse.password;
    delete userResponse.refreshToken;

    res.json({
      message: 'Login successful',
      user: userResponse,
      ...tokens
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Refresh token
app.post('/refresh', async (req, res) => {
  try {
    const { error } = refreshTokenValidation.validate(req.body);
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    const { refreshToken } = req.body;
    const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'your-refresh-secret-key';

    const decoded = jwt.verify(refreshToken, JWT_REFRESH_SECRET);
    const user = await User.findById(decoded.userId);

    if (!user) {
      return res.status(401).json({ error: 'Invalid refresh token' });
    }

    // Verify refresh token in Redis
    const storedRefreshToken = await redis.get(`refresh:${user._id}`);
    if (storedRefreshToken !== refreshToken) {
      return res.status(401).json({ error: 'Invalid refresh token' });
    }

    // Generate new tokens
    const tokens = generateTokens(user);

    // Update refresh token in Redis
    await redis.setEx(`refresh:${user._id}`, 7 * 24 * 60 * 60, tokens.refreshToken);

    res.json(tokens);
  } catch (error) {
    res.status(401).json({ error: 'Invalid refresh token' });
  }
});

// Logout
app.post('/logout', authenticateToken, async (req, res) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    // Add token to blacklist with expiry (15 minutes)
    await redis.setEx(`blacklist:${token}`, 15 * 60, 'true');

    // Remove refresh token
    await redis.del(`refresh:${req.user.userId}`);

    res.json({ message: 'Logout successful' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Protected route example
app.get('/profile', authenticateToken, async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select('-password -refreshToken');
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json(user);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Verify token (for other services)
app.post('/verify', async (req, res) => {
  try {
    const { token } = req.body;
    const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key';

    // Check if token is blacklisted
    const isBlacklisted = await redis.get(`blacklist:${token}`);
    if (isBlacklisted) {
      return res.status(401).json({ valid: false, error: 'Token invalidated' });
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    res.json({ valid: true, user: decoded });
  } catch (error) {
    res.json({ valid: false, error: error.message });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`🔐 Auth Service running on port ${PORT}`);
});