import { z } from "zod";
export const checklistSchema = z.array(
  z.object({
    id: z.string().uuid(),
    label: z.string(),
    section: z.string(),
    note: z.string(),
    done: z.boolean(),
    removed: z.boolean().optional(),
    original: z.boolean().optional(),
  }),
);
export type ChecklistEntry = z.infer<typeof checklistSchema>[number];
