import { z } from 'zod';

export const setAqiDeviationRangeSchema = z.object({
  minTemp: z.number().min(-100).max(100),
  maxTemp: z.number().min(-100).max(100),
}).refine(data => data.minTemp < data.maxTemp, {
  message: "minTemp must be less than maxTemp",
  path: ["minTemp"]
});

export type SetAqiDeviationRangeInput = z.infer<typeof setAqiDeviationRangeSchema>;
