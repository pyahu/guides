import { z } from 'zod';
export const Products = z.record(z.string(), z.object({ en: z.string(), pt: z.string() }));
export const products: z.infer<typeof Products> = {
  stand: { en: 'Laptop stand', pt: 'Suporte para notebook' },
  display: { en: 'Studio monitor', pt: 'Monitor de estúdio' },
  keyboard: { en: 'Wireless keyboard', pt: 'Teclado sem fio' },
  dock: { en: 'USB-C dock', pt: 'Estação USB-C' },
};
