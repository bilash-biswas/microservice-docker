const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const bcrypt = require("bcryptjs");
const { rateLimit } = require('express-rate-limit');

const User = require("./models/User");
const redis = require("./config/redis");

const app = express();
const PORT = 3001;

// Middleware
app.use(cors());
app.use(helmet());
app.use(morgan("combined"));
app.use(express.json());

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: 100, // Limit each IP to 100 requests per windowMs
  message: 'Too many requests from this IP, please try again later.'
});
app.use(limiter);

// Connect to MongoDB
mongoose.connect("mongodb://admin:password@mongodb:27017/users?authSource=admin", {
  useNewUrlParser: true,
  useUnifiedTopology: true,
});

// Cache middleware
const cache = (duration = 300) => {
  return async (req, res, next) => {
    if (req.method !== 'GET') {
      return next();
    }

    const key = `user-service:${req.originalUrl}`;
    
    try {
      const cachedData = await redis.get(key);
      if (cachedData) {
        console.log('✅ Serving from cache:', key);
        return res.json(JSON.parse(cachedData));
      }

      // Store original send function
      const originalJson = res.json;
      res.json = function(data) {
        // Cache the response (non-blocking)
        redis.setEx(key, duration, JSON.stringify(data))
          .catch(err => console.error('Cache set error:', err));
        
        // Call original function
        originalJson.call(this, data);
      };

      next();
    } catch (error) {
      console.error('Cache middleware error:', error);
      next();
    }
  };
};

// Invalidate cache
const invalidateCache = async (pattern) => {
  try {
    const keys = await redis.keys(`user-service:${pattern}*`);
    if (keys.length > 0) {
      await redis.del(keys);
      console.log(`🗑️ Invalidated cache: ${pattern}`);
    }
  } catch (error) {
    console.error('Cache invalidation error:', error);
  }
};

// Routes
app.get('/health', (req, res) => {
  res.status(200).json({ 
    status: 'User Service is running',
    timestamp: new Date().toISOString()
  });
});

// Get all users with caching
app.get("/", cache(300), async (req, res) => {
  try {
    const users = await User.find().select("-password");
    res.json(users);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get user by ID with caching
app.get("/:id", cache(600), async (req, res) => {
  try {
    const user = await User.findById(req.params.id).select("-password");
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }
    res.json(user);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create user
app.post("/", async (req, res) => {
  try {
    const { name, email, password, role } = req.body;

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = new User({
      name,
      email,
      password: hashedPassword,
      role,
    });

    await user.save();

    const userResponse = user.toObject();
    delete userResponse.password;

    // Invalidate users cache
    await invalidateCache('');

    res.status(201).json(userResponse);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Update user
app.put("/:id", async (req, res) => {
  try {
    const user = await User.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
    }).select("-password");

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    // Invalidate cache for this user and all users
    await invalidateCache('');
    await redis.del(`user-service:/${req.params.id}`);

    res.json(user);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Delete user
app.delete("/:id", async (req, res) => {
  try {
    const user = await User.findByIdAndDelete(req.params.id);
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    // Invalidate cache
    await invalidateCache('');
    await redis.del(`user-service:/${req.params.id}`);

    res.json({ message: "User deleted successfully" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 User Service running on port ${PORT}`);
});