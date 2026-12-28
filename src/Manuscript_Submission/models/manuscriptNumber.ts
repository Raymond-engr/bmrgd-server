import { Schema, model } from 'mongoose';

const Counter = model<{ _id: string; seq: number }>(
  'Counter',
  new Schema({ _id: String, seq: { type: Number, default: 0 } }),
  'Counters'
);

/** BMRGD-2026-0001, counted per year. The increment is atomic. */
export const nextManuscriptNumber = async (
  year = new Date().getFullYear()
): Promise<string> => {
  const counter = await Counter.findOneAndUpdate(
    { _id: `manuscript-${year}` },
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return `BMRGD-${year}-${String(counter!.seq).padStart(4, '0')}`;
};

/** A revision keeps its number and counts -R1, -R2. */
export const revisionNumber = (current?: string): string | undefined => {
  if (!current) return undefined;
  const [, base, last] = current.match(/^(.*?)(?:-R(\d+))?$/)!;
  return `${base}-R${Number(last || 0) + 1}`;
};
