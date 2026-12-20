import SliderMessage from "../models/SliderMessage";
import { connectDB } from "../../server/db/connect";
import mongoose from "mongoose";
import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";

// The public list is cached (it's shown on every page load); any change clears it
export const SLIDER_TAG = "slider-messages";
// The bar is rendered by the root layout on every page, so a change refreshes every cached page too
const changed = () => {
  revalidateTag(SLIDER_TAG);
  revalidatePath("/", "layout");
};

// GET all messages (admin)
export async function getAllSliderMessages() {
  await connectDB();
  const messages = await SliderMessage.find().sort({ order: 1, createdAt: -1 });
  return messages;
}

// GET active messages (public)
export const getCachedActiveSliderMessages = unstable_cache(
  async () => JSON.parse(JSON.stringify(await getActiveSliderMessages())),
  ["slider-messages-active"],
  { tags: [SLIDER_TAG], revalidate: 3600 }
);

export async function getActiveSliderMessages() {
  await connectDB();
  const messages = await SliderMessage.find({ isActive: true }).sort({ order: 1, createdAt: -1 });
  return messages;
}

// CREATE new message
export async function createSliderMessage(data) {
  await connectDB();

  // Get max order
  const maxOrderDoc = await SliderMessage.findOne().sort({ order: -1 });
  const maxOrder = maxOrderDoc ? maxOrderDoc.order : 0;

  const newMessage = await SliderMessage.create({
    ...data,
    order: data.order !== undefined ? data.order : maxOrder + 1,
  });

  changed();
  return newMessage;
}

// UPDATE message
export async function updateSliderMessage(id, data) {
  await connectDB();

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new Error("Invalid message ID");
  }

  const updated = await SliderMessage.findByIdAndUpdate(
    id,
    { ...data, updatedAt: Date.now() },
    { new: true, runValidators: true }
  );

  if (!updated) {
    throw new Error("Message not found");
  }

  changed();
  return updated;
}

// DELETE message
export async function deleteSliderMessage(id) {
  await connectDB();

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new Error("Invalid message ID");
  }

  const deleted = await SliderMessage.findByIdAndDelete(id);

  if (!deleted) {
    throw new Error("Message not found");
  }

  // Reorder remaining messages
  const remaining = await SliderMessage.find().sort({ order: 1 });
  for (let i = 0; i < remaining.length; i++) {
    remaining[i].order = i;
    await remaining[i].save();
  }

  changed();
  return { success: true, message: "Message deleted successfully" };
}

// REORDER messages
export async function reorderSliderMessages(messageIds) {
  await connectDB();

  for (let i = 0; i < messageIds.length; i++) {
    await SliderMessage.findByIdAndUpdate(messageIds[i], { order: i });
  }

  const messages = await SliderMessage.find().sort({ order: 1 });
  changed();
  return messages;
}

