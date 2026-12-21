import { z } from "zod";

export const approvalFields = {
  approverUserId: z.string().uuid(),
  managerPin: z.string(),
};
