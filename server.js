require('dotenv').config();
const express = require('express');
const path = require('path');
const mongoose = require('mongoose');
const morgan = require('morgan');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const helmet = require('helmet');
const mongoSanitize = require('express-mongo-sanitize');
const xss = require('xss-clean');
const cloudinary = require('cloudinary').v2;
const fileUpload = require('express-fileupload');
const nodemailer = require('nodemailer');
const cors = require('cors');
const multer = require('multer');
const streamifier = require('streamifier');
const jwt = require('jsonwebtoken');
const webPush = require('web-push');

const Complaint = require('./models/Complaint');
const User = require('./models/User');
const { authMiddleware } = require('./middleware/auth');

const app = express();
const PORT = process.env.PORT || 5000;

// Security middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "blob:", "res.cloudinary.com"],
      scriptSrc: ["'self'", "'unsafe-inline'", "maps.googleapis.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "fonts.googleapis.com"],
      fontSrc: ["'self'", "fonts.gstatic.com"],
      connectSrc: ["'self'", "maps.googleapis.com"]
    }
  }
}));

app.use(mongoSanitize()); // Prevent NoSQL injection
app.use(xss()); // Prevent XSS attacks

// CORS configuration
const corsOptions = {
  origin: process.env.NODE_ENV === 'production' 
    ? process.env.ALLOWED_ORIGINS?.split(',') || ['https://mycity.railway.app']
    : 'http://localhost:3000',
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true
};
app.use(cors(corsOptions));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per windowMs
  message: 'Too many requests from this IP, please try again later'
});
app.use('/api/', limiter);

app.use(compression()); // Compress responses
app.use(express.json({ limit: '10kb' })); // Limit request size
app.use(express.urlencoded({ extended: true, limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(morgan('combined')); // Detailed logging in production

// configure cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// configure web push
const vapidKeys = {
  publicKey: process.env.VAPID_PUBLIC_KEY || 'BMJ_7MNB8_YM4lMDWK-LHn7Oe-sNtzdZBkzgNf3SevN8eP9MgE8kPXUQ8b-MaQI_vCMk5bfKStq1vID_tpuocug',
  privateKey: process.env.VAPID_PRIVATE_KEY || 'kVJJfWlK7fc0xRSrlfQz4bANU4zRUpZvOUIAS74pmW8'
};

webPush.setVapidDetails(
  'mailto:admin@mycity.local',
  vapidKeys.publicKey,
  vapidKeys.privateKey
);

// connect to mongo with retry logic
const connectWithRetry = async (retries = 5, interval = 5000) => {
  try {
    await mongoose.connect(process.env.MONGODB_URI, {
      dbName: 'mycity',
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    });
    console.log('Connected to MongoDB');
    ensureInitialAdmin().catch(e => console.error('init admin error', e));
  } catch (err) {
    console.error('MongoDB connection error', err);
    if (retries > 0) {
      console.log(`Retrying connection in ${interval/1000} seconds... (${retries} attempts remaining)`);
      setTimeout(() => connectWithRetry(retries - 1, interval), interval);
    } else {
      console.error('Failed to connect to MongoDB after multiple retries');
      process.exit(1); // Exit if we can't connect to database
    }
  }
};

connectWithRetry();

async function ensureInitialAdmin(){
  const count = await User.countDocuments();
  if (count === 0) {
    const email = process.env.INITIAL_ADMIN_EMAIL || 'admin@mycity.local';
    const password = process.env.INITIAL_ADMIN_PASSWORD || 'AdminPass123!';
    await User.createFromEmailPassword(email, password, 'admin');
    console.log('Created initial admin:', email, 'password:', password);
  }
}

// multer memory storage
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// email transporter (if configured)
let transporter = null;
if (process.env.EMAIL_USER && process.env.EMAIL_PASSWORD) {
  transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASSWORD }
  });
}

// In-memory store for push subscriptions (in production, use a database)
const pushSubscriptions = new Map();

async function sendStatusEmail(complaint){
  if (!transporter || !complaint.email) return;
  try{
    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: complaint.email,
      subject: `Complaint ${complaint._id} status: ${complaint.status}`,
      text: `Your complaint is now: ${complaint.status}\nDescription: ${complaint.description}`
    });
  } catch(e){ console.error('email send error', e); }
}

async function sendPushNotification(complaint) {
  // Get subscription for this complaint (in a real app, you'd store this with the complaint)
  // For demo purposes, we'll send to all subscribed users
  const subscriptions = Array.from(pushSubscriptions.values());
  
  if (subscriptions.length === 0) return;
  
  const notificationPayload = JSON.stringify({
    title: `Complaint ${complaint._id.substring(0, 8)} updated`,
    body: `Status changed to: ${complaint.status}`,
    icon: '/favicon.ico',
    data: {
      url: `/complaint/${complaint._id}`,
      complaintId: complaint._id
    }
  });
  
  // Send notifications
  const sendPromises = subscriptions.map(sub => {
    return webPush.sendNotification(sub, notificationPayload)
      .catch(err => {
        console.error('Push notification error:', err);
        // Remove invalid subscriptions
        pushSubscriptions.forEach((value, key) => {
          if (value.endpoint === sub.endpoint) {
            pushSubscriptions.delete(key);
          }
        });
      });
  });
  
  await Promise.all(sendPromises);
}

// Health check for Render
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    time: new Date(),
    mongodb: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected'
  });
});

// Validation middleware for complaints
function validateComplaint(req, res, next) {
  const { description, lat, lng, email } = req.body;
  
  // Description is required
  if (!description || description.trim().length === 0) {
    return res.status(400).json({ error: 'Description is required' });
  }
  
  // Description should not be too long
  if (description.length > 1000) {
    return res.status(400).json({ error: 'Description must be less than 1000 characters' });
  }
  
  // Email validation if provided
  if (email && email.length > 0) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({ error: 'Invalid email format' });
    }
  }
  
  // Latitude and longitude validation if provided
  if (lat || lng) {
    const latFloat = parseFloat(lat);
    const lngFloat = parseFloat(lng);
    
    if (isNaN(latFloat) || isNaN(lngFloat)) {
      return res.status(400).json({ error: 'Invalid latitude or longitude' });
    }
    
    if (latFloat < -90 || latFloat > 90) {
      return res.status(400).json({ error: 'Latitude must be between -90 and 90' });
    }
    
    if (lngFloat < -180 || lngFloat > 180) {
      return res.status(400).json({ error: 'Longitude must be between -180 and 180' });
    }
    
    // Add validated values back to req.body
    req.body.lat = latFloat;
    req.body.lng = lngFloat;
  }
  
  next();
}

// routes
app.post('/api/complaints', upload.single('photo'), validateComplaint, async (req, res) => {
  try {
    const { description, lat, lng, email } = req.body;

    let photoUrl = null;
    if (req.file) {
      // Validate file type
      const allowedTypes = ['image/jpeg', 'image/png', 'image/gif'];
      if (!allowedTypes.includes(req.file.mimetype)) {
        return res.status(400).json({ error: 'Invalid file type. Only JPEG, PNG, and GIF are allowed.' });
      }
      
      // Validate file size (5MB max)
      if (req.file.size > 5 * 1024 * 1024) {
        return res.status(400).json({ error: 'File too large. Maximum size is 5MB.' });
      }
      
      // upload to cloudinary via stream
      const result = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream({ folder: 'mycity' }, (error, result) => {
          if (error) return reject(error);
          resolve(result);
        });
        streamifier.createReadStream(req.file.buffer).pipe(stream);
      });
      photoUrl = result.secure_url;
    }

    const c = await Complaint.create({ description, email: email || null, lat: lat?parseFloat(lat):null, lng: lng?parseFloat(lng):null, photoUrl });
    res.json(c);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'server error' });
  }
});

// Validation middleware for login
function validateLogin(req, res, next) {
  const { email, password } = req.body;
  
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }
  
  // Email validation
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return res.status(400).json({ error: 'Invalid email format' });
  }
  
  // Password validation
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }
  
  next();
}

// auth
app.post('/api/auth/login', validateLogin, async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email });
  if (!user) return res.status(401).json({ error: 'Invalid credentials' });
  const ok = await user.comparePassword(password);
  if (!ok) return res.status(401).json({ error: 'Invalid credentials' });
  const token = jwt.sign({ id: user._id, email: user.email, role: user.role }, process.env.JWT_SECRET, { expiresIn: '12h' });
  res.json({ token });
});

// admin: list all complaints
app.get('/api/complaints', authMiddleware, async (req, res) => {
  const comps = await Complaint.find().sort({ createdAt: -1 });
  res.json(comps);
});

// get single complaint (public)
app.get('/api/complaints/:id', async (req, res) => {
  const c = await Complaint.findById(req.params.id);
  if (!c) return res.status(404).json({ error: 'not found' });
  res.json(c);
});

// Validation middleware for status update
function validateStatusUpdate(req, res, next) {
  const { status } = req.body;
  
  if (!status) {
    return res.status(400).json({ error: 'Status is required' });
  }
  
  // Validate status value
  const validStatuses = ['Pending', 'In Progress', 'Resolved'];
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ error: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
  }
  
  next();
}

// admin update status
app.put('/api/complaints/:id/status', authMiddleware, validateStatusUpdate, async (req, res) => {
  const { status } = req.body;
  const c = await Complaint.findById(req.params.id);
  if (!c) return res.status(404).json({ error: 'Complaint not found' });
  c.status = status;
  c.updatedAt = new Date();
  await c.save();
  // send email if configured
  sendStatusEmail(c).catch(e=>console.error(e));
  // send push notification
  sendPushNotification(c).catch(e=>console.error(e));
  res.json(c);
});

// public resolved
app.get('/api/resolved', async (req, res) => {
  const resolved = await Complaint.find({ status: 'Resolved' }).sort({ updatedAt: -1 });
  res.json(resolved);
});

// Validation middleware for push subscription
function validatePushSubscription(req, res, next) {
  const subscription = req.body;
  
  if (!subscription) {
    return res.status(400).json({ error: 'Subscription data required' });
  }
  
  if (!subscription.endpoint) {
    return res.status(400).json({ error: 'Subscription endpoint required' });
  }
  
  // Validate endpoint URL
  try {
    new URL(subscription.endpoint);
  } catch (e) {
    return res.status(400).json({ error: 'Invalid endpoint URL' });
  }
  
  next();
}

// Push notification subscription
app.post('/api/push/subscribe', express.json(), validatePushSubscription, async (req, res) => {
  const subscription = req.body;
  
  // Store subscription (in production, store in database)
  const subscriptionId = subscription.endpoint;
  pushSubscriptions.set(subscriptionId, subscription);
  
  res.json({ success: true });
});

// Validation middleware for chatbot
function validateChatbot(req, res, next) {
  const { message, id } = req.body || {};
  
  if (!message) {
    return res.status(400).json({ error: 'Message is required' });
  }
  
  // Message should not be too long
  if (message.length > 500) {
    return res.status(400).json({ error: 'Message must be less than 500 characters' });
  }
  
  // ID validation if provided
  if (id && id.length !== 24) { // MongoDB ObjectId length
    return res.status(400).json({ error: 'Invalid complaint ID format' });
  }
  
  next();
}

// chatbot
app.post('/api/chatbot', express.json(), validateChatbot, async (req, res) => {
  const { message, id } = req.body || {};
  
  const lower = message.toLowerCase();
  
  // Handle complaint status requests
  if (lower.includes('status') || lower.includes('what is the status') || lower.includes('where is my complaint') || lower.includes('track complaint')) {
    if (!id) return res.json({ 
      reply: 'Please provide your complaint ID. You can find it in your confirmation email or receipt.',
      suggestions: ['What is the status of complaint [ID]?', 'Track complaint [ID]', 'Where is my complaint [ID]?']
    });
    
    const c = await Complaint.findById(id);
    if (!c) return res.json({ reply: `I couldn't find a complaint with ID ${id}. Please check the ID and try again.` });
    
    // Enhanced status response with more details
    const statusMessages = {
      'Pending': `Your complaint is currently pending review. We'll assign it to a team soon.`,
      'In Progress': `Great news! Your complaint is being actively worked on by our team.`,
      'Resolved': `Your complaint has been resolved. Thank you for helping improve our community!`
    };
    
    const statusMessage = statusMessages[c.status] || `Your complaint is currently: ${c.status}.`;
    const createdAt = new Date(c.createdAt).toLocaleDateString();
    
    return res.json({ 
      reply: `${statusMessage}

Complaint details:
- Description: ${c.description.substring(0, 100)}${c.description.length > 100 ? '...' : ''}
- Submitted: ${createdAt}
- Current status: ${c.status}`,
      suggestions: c.status === 'Resolved' ? ['Report another issue', 'View all resolved issues'] : ['When will this be resolved?', 'Contact support']
    });
  }
  
  // Handle general inquiries
  if (lower.includes('hello') || lower.includes('hi') || lower.includes('hey')) {
    return res.json({ 
      reply: 'Hello! I\'m the My City assistant. I can help you track your complaints. Please provide your complaint ID to get started.',
      suggestions: ['Track complaint [ID]', 'What can I do?']
    });
  }
  
  if (lower.includes('thank')) {
    return res.json({ 
      reply: 'You\'re welcome! Is there anything else I can help you with?',
      suggestions: ['Track another complaint', 'Report new issue']
    });
  }
  
  if (lower.includes('help') || lower.includes('what can you do')) {
    return res.json({ 
      reply: 'I\'m here to help you track your civic complaints. Just provide me with your complaint ID and I\'ll give you the latest status update.',
      suggestions: ['Track complaint [ID]', 'How do I report an issue?']
    });
  }
  
  if (lower.includes('report') || lower.includes('new issue') || lower.includes('complaint')) {
    return res.json({ 
      reply: 'You can report a new issue by visiting our homepage and filling out the complaint form. It\'s quick and easy!',
      suggestions: ['Go to complaint form', 'What information do I need?']
    });
  }
  
  // Default response
  res.json({ 
    reply: `I understand you're asking about "${message}". I\'m best at helping with tracking complaint statuses. Please provide your complaint ID to get started.`,
    suggestions: ['Track complaint [ID]', 'Help']
  });
});

// fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Global error handling
app.use((err, req, res, next) => {
  console.error(err.stack);
  const statusCode = err.statusCode || 500;
  const message = process.env.NODE_ENV === 'production' 
    ? 'An error occurred' 
    : err.message || 'Internal server error';
  
  res.status(statusCode).json({
    status: 'error',
    message,
    ...(process.env.NODE_ENV !== 'production' && { stack: err.stack })
  });
});

// Graceful shutdown
const server = app.listen(PORT, () => {
  console.log(`Server running in ${process.env.NODE_ENV || 'development'} mode on port ${PORT}`);
});

// Handle unhandled promise rejections
process.on('unhandledRejection', (err) => {
  console.error('UNHANDLED REJECTION! 💥 Shutting down...');
  console.error(err);
  // Close server & exit process
  server.close(() => {
    process.exit(1);
  });
});

// Handle uncaught exceptions
process.on('uncaughtException', (err) => {
  console.error('UNCAUGHT EXCEPTION! 💥 Shutting down...');
  console.error(err);
  process.exit(1);
});
