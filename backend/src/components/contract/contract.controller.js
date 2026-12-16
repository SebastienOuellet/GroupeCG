import * as contractService from "./contract.service.js";
import { requireRole } from "../../middlewares/requireRole.js";
import { USER_ROLES } from "../user/user.constants.js";

const adminOnly = requireRole(USER_ROLES.ADMIN);

const getContracts = async (req, res, next) => {
  try {
    const { seasonYear, status, routeId, clientId } = req.query;
    const contracts = await contractService.getContracts({ seasonYear, status, routeId, clientId });
    res.status(200).json(contracts);
  } catch (error) {
    next(error);
  }
};

const getContractById = async (req, res, next) => {
  try {
    const contract = await contractService.getContractById(req.params.id);
    res.status(200).json(contract);
  } catch (error) {
    next(error);
  }
};

const createContract = async (req, res, next) => {
  try {
    const contract = await contractService.createContract(req.body, { actor: req.user });
    res.status(201).json(contract);
  } catch (error) {
    next(error);
  }
};

const updateContract = async (req, res, next) => {
  try {
    const contract = await contractService.updateContract(req.params.id, req.body, { actor: req.user });
    res.status(200).json(contract);
  } catch (error) {
    next(error);
  }
};

const cancelContract = async (req, res, next) => {
  try {
    const contract = await contractService.cancelContract(req.params.id, { reasonCode: req.body?.reasonCode, reason: req.body?.reason }, { actor: req.user });
    res.status(200).json(contract);
  } catch (error) {
    next(error);
  }
};

const deleteContract = async (req, res, next) => {
  try {
    res.status(200).json(await contractService.deleteContract(req.params.id, { actor: req.user }));
  } catch (error) {
    next(error);
  }
};

const getItemSuggestions = async (req, res, next) => {
  try {
    res.status(200).json(await contractService.getItemSuggestions());
  } catch (error) {
    next(error);
  }
};

/** PDF du contrat. `?download=1` : téléchargement ; sinon affichage (aperçu). */
const getContractDocument = async (req, res, next) => {
  try {
    const { buffer, filename } = await contractService.getContractDocument(req.params.id, { dueDate: req.query.dueDate });
    const disposition = req.query.download ? "attachment" : "inline";
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `${disposition}; filename="${filename}"`);
    res.setHeader("Cache-Control", "no-store");
    res.status(200).send(buffer);
  } catch (error) {
    next(error);
  }
};

const sendContractToClient = async (req, res, next) => {
  try {
    res.status(200).json(await contractService.sendContractToClient(req.params.id, { dueDate: req.body?.dueDate }, { actor: req.user }));
  } catch (error) {
    next(error);
  }
};

const payInstallment = async (req, res, next) => {
  try {
    res.status(200).json(await contractService.payInstallment(Number(req.params.id), Number(req.params.installmentId), { actor: req.user }));
  } catch (error) {
    next(error);
  }
};

const unpayInstallment = async (req, res, next) => {
  try {
    res.status(200).json(await contractService.unpayInstallment(Number(req.params.id), Number(req.params.installmentId), { actor: req.user }));
  } catch (error) {
    next(error);
  }
};

const rolloverSeason = async (req, res, next) => {
  try {
    const result = await contractService.rolloverSeason({ fromSeasonYear: req.body.fromSeasonYear }, { actor: req.user });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const contractController = {
  routes: [
    { method: "GET", url: "", middleware: [adminOnly, getContracts], authRequired: true },
    { method: "GET", url: "/item-suggestions", middleware: [adminOnly, getItemSuggestions], authRequired: true },
    { method: "GET", url: "/:id", middleware: [adminOnly, getContractById], authRequired: true },
    { method: "POST", url: "", middleware: [adminOnly, createContract], authRequired: true },
    { method: "POST", url: "/rollover", middleware: [adminOnly, rolloverSeason], authRequired: true },
    { method: "GET", url: "/:id/document", middleware: [adminOnly, getContractDocument], authRequired: true },
    { method: "POST", url: "/:id/send", middleware: [adminOnly, sendContractToClient], authRequired: true },
    { method: "PUT", url: "/:id", middleware: [adminOnly, updateContract], authRequired: true },
    { method: "POST", url: "/:id/installments/:installmentId/paid", middleware: [adminOnly, payInstallment], authRequired: true },
    { method: "DELETE", url: "/:id/installments/:installmentId/paid", middleware: [adminOnly, unpayInstallment], authRequired: true },
    { method: "POST", url: "/:id/cancel", middleware: [adminOnly, cancelContract], authRequired: true },
    { method: "DELETE", url: "/:id", middleware: [adminOnly, deleteContract], authRequired: true }
  ]
};
