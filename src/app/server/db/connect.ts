import mongoose from 'mongoose';
// Register all models so populate() never hits an unregistered ref
import '@/app/server/models';
import { DB_TIMING, watchDbClient } from '@/app/server/lib/dbTiming';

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
    // Connection pooling. Connections open as requests need them, with no minimum kept open (a
    // minimum of 2 made the pool reopen connections over and over). A connection left idle for a
    // minute is closed: every warm Vercel instance holds its own pool, so pools that never shrank
    // filled the free Atlas cluster's 500-connection limit and new connections were refused.
    maxPoolSize: 5, // Maximum connections in the pool, per instance
    maxIdleTimeMS: 60000, // Close a connection after a minute unused
    retryWrites: true,
    retryReads: true,
    // Timeouts
    serverSelectionTimeoutMS: 5000, // 5 seconds to select a server
    connectTimeoutMS: 10000, // 10 seconds to connect
    socketTimeoutMS: 45000, // 45 seconds for socket operations
    // With KC_TIMING_LOGS=1, report each command's round trip so the timing logs can tell time in
    // the database apart from waiting for a connection (see lib/dbTiming)
    monitorCommands: DB_TIMING,
    // Don't create collections and indexes on every start in production. Left on, each new server
    // instance sent about 280 create/createIndexes commands (one per model and index) as it
    // connected; they took every pool connection, so its first requests waited seconds, and on the
    // free Atlas tier they used up the cluster's 100 operations a second. The indexes already exist;
    // when a schema gains a new one, run scripts/sync-indexes.mjs. Development keeps creating them.
    autoIndex: process.env.NODE_ENV !== 'production',
    autoCreate: process.env.NODE_ENV !== 'production',
  });

  try {
    cached.conn = await cached.promise;
    console.log('✅ MongoDB connected with connection pooling enabled');
    watchDbClient(mongoose.connection.getClient());

    // Handle connection events (added once: this runs again after a reconnect)
    if (!cached.listening) {
      cached.listening = true;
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
    }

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

