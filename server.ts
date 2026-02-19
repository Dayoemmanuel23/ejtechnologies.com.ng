import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import dotenv from 'dotenv';
import joi from 'joi';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';

dotenv.config({ path: '.env.local' });

const app = express();
const PORT = process.env.PORT || 5000;

// --- 1. CORE SECURITY ---
app.use(helmet());

// --- 2. CUSTOM CORS ---
app.use((req, res, next) => {
  const origin = req.headers.origin;
  res.header('Access-Control-Allow-Origin', origin || '*');
  res.header('Access-Control-Allow-Methods', 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  res.header('Access-Control-Allow-Credentials', 'true');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// --- 3. BODY PARSERS ---
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true, limit: '10kb' }));

// --- 4. MANUAL SANITIZER (NO MORE TYPEERRORS) ---
const sanitizeInput = (obj) => {
  if (typeof obj !== 'object' || obj === null) return obj;
  const clean = Array.isArray(obj) ? [] : {};
  for (const key in obj) {
    // Remove keys starting with $ (NoSQL Injection)
    if (!key.startsWith('$')) {
      clean[key] = typeof obj[key] === 'object' ? sanitizeInput(obj[key]) : obj[key];
    }
  }
  return clean;
};

// --- 5. RATE LIMITING ---
const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { error: 'Too many submissions. Please try again later.' }
});

// --- MODELS ---
const Contact = mongoose.model('Contact', new mongoose.Schema({
  name: String, email: String, phone: String, service: String, message: String,
  createdAt: { type: Date, default: Date.now }
}));

const Newsletter = mongoose.model('Newsletter', new mongoose.Schema({
  email: { type: String, unique: true },
  subscribedAt: { type: Date, default: Date.now }
}));

// --- VALIDATION SCHEMA ---
const contactValidation = joi.object({
  name: joi.string().trim().min(2).max(100).pattern(/^[a-zA-Z\-']+(?: [a-zA-Z\-']+)*$/).required(),
  email: joi.string().trim().email().max(255).required(),
  phone: joi.string().trim().pattern(/^[0-9]+$/).min(10).max(15).required(),
  // Accept any service title from SERVICES (sync with frontend)
  service: joi.string().required(),
  message: joi.string().trim().min(10).max(1000).custom((value, helpers) => {
    const suspicious = /[{};=]|<script|function|\b(alias|resolve|path)\b/i;
    if (suspicious.test(value)) return helpers.error('any.invalid');
    return value;
  }).required()
});

// --- ROUTES ---

app.get('/api/health', (req, res) => res.json({ status: 'Server is running' }));

app.post('/api/contact', contactLimiter, async (req, res) => {
  // Manually sanitize the body instead of using the middleware
  const cleanBody = sanitizeInput(req.body);
  
  const { error, value } = contactValidation.validate(cleanBody, { abortEarly: false });
  
  if (error) {
    return res.status(400).json({ 
      error: 'Validation Error', 
      details: error.details.map(d => d.message) 
    });
  }

  try {
    const contact = new Contact(value);
    await contact.save();
    res.status(201).json({ success: true, message: 'Message sent!' });
  } catch (err) {
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.post('/api/subscribe', async (req, res) => {
  const { email } = sanitizeInput(req.body);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Valid email required' });
  }
  try {
    await new Newsletter({ email }).save();
    res.status(201).json({ success: true, message: 'Subscribed!' });
  } catch (err) {
    if (err.code === 11000) return res.status(400).json({ error: 'Already subscribed' });
    res.status(500).json({ error: 'Server Error' });
  }
});

// --- START ---
mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/EJ-TECHNOLOGIES')
  .then(() => {
    console.log('✅ MongoDB connected');
    app.listen(PORT, () => console.log(`🚀 Server running on http://localhost:${PORT}`));
  })
  .catch(err => console.error('❌ Connection error:', err));