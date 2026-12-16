import { z } from 'zod';
export const Orders = z.array(
  z.object({
    reference: z.string(),
    sku: z.string(),
    amountCents: z.number().int().positive(),
    open: z.boolean(),
  }),
);
