const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const nodemailer = require("nodemailer");

const Notification = require("./models/Notification");

const app = express();
const PORT = 3004;

// Middleware
app.use(cors());
app.use(helmet());
app.use(morgan("combined"));
app.use(express.json());

// Connect to MongoDB
mongoose.connect("mongodb://admin:password@mongodb:27017/notifications?authSource=admin", {
  useNewUrlParser: true,
  useUnifiedTopology: true,
});

// Mock email transporter (configure with real credentials in production)
const transporter = nodemailer.createTransport({
  host: "smtp.ethereal.email",
  port: 587,
  auth: {
    user: "your-email@example.com",
    pass: "your-password",
  },
});

// Routes
app.get("/health", (req, res) => {
  res.status(200).json({ status: "Notification Service is running" });
});

// Get all notifications
app.get("/", async (req, res) => {
  try {
    const notifications = await Notification.find();
    res.json(notifications);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create notification
app.post("/", async (req, res) => {
  try {
    const { userId, message, type = "email" } = req.body;

    const notification = new Notification({
      userId,
      message,
      type,
    });

    await notification.save();

    // Send email notification (mock implementation)
    if (type === "email") {
      try {
        // In production, you would send actual emails
        console.log(`Sending email to user ${userId}: ${message}`);

        // Mock email sending
        await new Promise((resolve) => setTimeout(resolve, 1000));

        notification.status = "sent";
        notification.sentAt = new Date();
        await notification.save();
      } catch (error) {
        notification.status = "failed";
        await notification.save();
        console.error("Failed to send email:", error);
      }
    }

    res.status(201).json(notification);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.listen(PORT, () => {
  console.log(`Notification Service running on port ${PORT}`);
});
