import * as historyService from "./history.service.js";
import { requireRole } from "../../middlewares/requireRole.js";
import { USER_ROLES } from "../user/user.constants.js";

const adminOnly = requireRole(USER_ROLES.ADMIN);

/** GET /history?contractId=… ou ?invoiceId=… */
const getHistory = async (req, res, next) => {
  try {
    const { contractId, invoiceId } = req.query;
    res.status(200).json(await historyService.getHistory({ contractId, invoiceId }));
  } catch (error) {
    next(error);
  }
};

export const historyController = {
  routes: [
    { method: "GET", url: "", middleware: [adminOnly, getHistory], authRequired: true }
  ]
};
