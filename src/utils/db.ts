// One cached MongoDB connection for every route. This used to call mongoose.connect() and log on
// every request; it now reuses the connection cached on `global` by server/db/connect.
export { connectDB } from "@/app/server/db/connect";
