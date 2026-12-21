import { z } from "zod";

export const budgetSchema = z.object({
  categoryId: z.string().uuid(),
  subcategoryId: z.string().uuid().optional().nullable(),
  amount: z.number().positive("Valor deve ser maior que zero"),
  // Any ISO date within the first month the budget is in effect — normalized via startOfMonth()
  // in the service. A budget is open-ended from there (migration 0045).
  month: z.string(),
});
export type BudgetInput = z.infer<typeof budgetSchema>;

// Editing changes the amount from `month` (the month open on screen) on; category/subcategory
// never change on an existing row.
export const updateBudgetSchema = z.object({
  id: z.string().uuid(),
  amount: z.number().positive("Valor deve ser maior que zero"),
  month: z.string(),
});
