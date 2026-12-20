import mongoose from 'mongoose';
// Register all models so populate() never hits an unregistered ref
import '@/app/server/models';

const MONGODB_URI = process.env.MONGODB_URI;

if (!MONGODB_URI) {
  throw new Error('Please add your MongoDB URI to .env.local');
}

/**
 * Global MongoDB connection cache
 * Prevents creating multiple connections in serverless environments
 */
let cached = global.mongoose;

if (!cached) {
  cached = global.mongoose = { conn: null, promise: null };
}

export const connectDB = async () => {
  // Return existing connection if already connected
  // (No logging here: this runs on every request)
  if (cached.conn) {
    return cached.conn;
  }

  // Return existing promise if connection is in progress
  if (cached.promise) {
    return cached.promise;
  }

  // Create new connection with pooling
  cached.promise = mongoose.connect(MONGODB_URI, {
    // Connection pooling. Connections open as requests need them and then stay open while the
    // instance lives: each new one costs a TLS handshake, so the pool no longer keeps a minimum of 2
    // nor closes idle ones after 45 seconds (which made it reopen them, over and over, to keep 2).
    maxPoolSize: 10, // Maximum connections in the pool
    retryWrites: true,
    retryReads: true,
    // Timeouts
    serverSelectionTimeoutMS: 5000, // 5 seconds to select a server
    connectTimeoutMS: 10000, // 10 seconds to connect
    socketTimeoutMS: 45000, // 45 seconds for socket operations
  });

  try {
    cached.conn = await cached.promise;
    console.log('✅ MongoDB connected with connection pooling enabled');
    
    // Handle connection events
    mongoose.connection.on('error', (err) => {
      console.error('❌ MongoDB connection error:', err);
      cached.conn = null;
      cached.promise = null;
    });

    mongoose.connection.on('disconnected', () => {
      console.warn('⚠️ MongoDB disconnected');
      cached.conn = null;
      cached.promise = null;
    });

    return cached.conn;
  } catch (error) {
    console.error('❌ Database connection failed:', error);
    cached.promise = null;
    throw error;
  }
};

/**
 * Gracefully close the database connection
 * Useful for cleanup in serverless environments
 */
export const disconnectDB = async () => {
  try {
    if (cached.conn) {
      await mongoose.disconnect();
      cached.conn = null;
      cached.promise = null;
      console.log('✅ MongoDB disconnected');
    }
  } catch (error) {
    console.error('❌ Error disconnecting from MongoDB:', error);
    throw error;
  }
};

