const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const axios = require("axios");

const Order = require("./models/Order");

const app = express();
const PORT = 3003;

// Middleware
app.use(cors());
app.use(helmet());
app.use(morgan("combined"));
app.use(express.json());

// Connect to MongoDB
mongoose.connect("mongodb://admin:password@mongodb:27017/orders?authSource=admin", {
  useNewUrlParser: true,
  useUnifiedTopology: true,
});

// Routes
app.get("/health", (req, res) => {
  res.status(200).json({ status: "Order Service is running" });
});

// Get all orders
app.get("/", async (req, res) => {
  try {
    const orders = await Order.find();
    res.json(orders);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get order by ID
app.get("/:id", async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }
    res.json(order);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create order
app.post("/", async (req, res) => {
  try {
    const { userId, items, shippingAddress } = req.body;

    // Validate user exists
    try {
      await axios.get(`http://user-service:3001/${userId}`);
    } catch (error) {
      return res.status(404).json({ error: "User not found" });
    }

    // Calculate total amount and validate products
    let totalAmount = 0;
    for (let item of items) {
      try {
        const productResponse = await axios.get(
          `http://product-service:3002/${item.productId}`
        );
        const product = productResponse.data;

        if (product.stock < item.quantity) {
          return res
            .status(400)
            .json({ error: `Insufficient stock for product ${product.name}` });
        }

        item.price = product.price;
        totalAmount += product.price * item.quantity;

        // Update product stock
        await axios.put(`http://product-service:3002/${item.productId}`, {
          stock: product.stock - item.quantity,
        });
      } catch (error) {
        return res
          .status(404)
          .json({ error: `Product ${item.productId} not found` });
      }
    }

    const order = new Order({
      userId,
      items,
      totalAmount,
      shippingAddress,
    });

    await order.save();

    // Send notification
    try {
      await axios.post("http://notification-service:3004/", {
        userId,
        message: `Your order #${order._id} has been placed successfully. Total amount: $${totalAmount}`,
      });
    } catch (error) {
      console.error("Failed to send notification:", error.message);
    }

    res.status(201).json(order);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Update order status
app.put("/:id/status", async (req, res) => {
  try {
    const { status } = req.body;
    const order = await Order.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true }
    );

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    res.json(order);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.listen(PORT, () => {
  console.log(`Order Service running on port ${PORT}`);
});
