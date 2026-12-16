import * as collectionService from "./collection.service.js";
import { requireRole } from "../../middlewares/requireRole.js";
import { USER_ROLES } from "../user/user.constants.js";

const adminOnly = requireRole(USER_ROLES.ADMIN);

/** Contrats en souffrance ou suspendus. */
const getCollectionList = async (req, res, next) => {
  try {
    res.status(200).json(await collectionService.getCollectionList());
  } catch (error) {
    next(error);
  }
};

const getContractCollection = async (req, res, next) => {
  try {
    res.status(200).json(await collectionService.getContractCollection(Number(req.params.id)));
  } catch (error) {
    next(error);
  }
};

const sendPaymentReminder = async (req, res, next) => {
  try {
    res.status(200).json(await collectionService.sendPaymentReminder(Number(req.params.id), { actor: req.user }));
  } catch (error) {
    next(error);
  }
};

/** Body : { reason, removeFromRoute? } */
const suspendService = async (req, res, next) => {
  try {
    const { reason, removeFromRoute } = req.body ?? {};
    res.status(200).json(await collectionService.suspendService(Number(req.params.id), { reason, removeFromRoute: removeFromRoute === true, actor: req.user }));
  } catch (error) {
    next(error);
  }
};

const resumeService = async (req, res, next) => {
  try {
    res.status(200).json(await collectionService.resumeService(Number(req.params.id), { actor: req.user }));
  } catch (error) {
    next(error);
  }
};

export const collectionController = {
  routes: [
    { method: "GET", url: "", middleware: [adminOnly, getCollectionList], authRequired: true },
    { method: "GET", url: "/contract/:id", middleware: [adminOnly, getContractCollection], authRequired: true },
    { method: "POST", url: "/contract/:id/reminder", middleware: [adminOnly, sendPaymentReminder], authRequired: true },
    { method: "POST", url: "/contract/:id/suspend", middleware: [adminOnly, suspendService], authRequired: true },
    { method: "POST", url: "/contract/:id/resume", middleware: [adminOnly, resumeService], authRequired: true }
  ]
};
