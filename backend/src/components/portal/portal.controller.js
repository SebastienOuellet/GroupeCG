import * as portalService from "./portal.service.js";
import { portalAuth } from "./portal.auth.js";
import { portalRateLimit, portalTrackingRateLimit, publicRateLimit } from "../../middlewares/rateLimit.js";
import { getPortalTracking } from "../tracking/tracking.service.js";

const requestLoginLink = async (req, res, next) => {
  try {
    res.status(202).json(await portalService.requestLoginLink(req.body ?? {}, req.ip));
  } catch (error) {
    next(error);
  }
};

const verifyLoginLink = async (req, res, next) => {
  try {
    res.status(200).json(await portalService.verifyLoginLink(req.body ?? {}, req.ip));
  } catch (error) {
    next(error);
  }
};

const getMe = async (req, res, next) => {
  try {
    res.status(200).json(await portalService.getMe(req.portalContractId));
  } catch (error) {
    next(error);
  }
};

const createTenant = async (req, res, next) => {
  try {
    const tenant = await portalService.createTenant(req.portalContractId, req.body, req.ip);
    res.status(201).json(tenant);
  } catch (error) {
    next(error);
  }
};

const updateTenant = async (req, res, next) => {
  try {
    const tenant = await portalService.updateTenant(req.portalContractId, req.params.id, req.body, req.ip);
    res.status(200).json(tenant);
  } catch (error) {
    next(error);
  }
};

const deactivateTenant = async (req, res, next) => {
  try {
    await portalService.deactivateTenant(req.portalContractId, req.params.id);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
};

const updatePreferences = async (req, res, next) => {
  try {
    const preferences = await portalService.updatePreferences(req.portalContractId, req.body, req.ip);
    res.status(200).json(preferences);
  } catch (error) {
    next(error);
  }
};

const getTracking = async (req, res, next) => {
  try {
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json(await getPortalTracking(req.portalContractId));
  } catch (error) {
    next(error);
  }
};

export const portalController = {
  routes: [
    { method: "POST", url: "/login-link", middleware: [portalRateLimit, requestLoginLink], authRequired: false },
    { method: "POST", url: "/login-link/verify", middleware: [portalRateLimit, verifyLoginLink], authRequired: false },
    { method: "GET", url: "/me", middleware: [publicRateLimit, portalAuth, getMe], authRequired: false },
    { method: "GET", url: "/tracking", middleware: [portalTrackingRateLimit, portalAuth, getTracking], authRequired: false },
    { method: "POST", url: "/tenants", middleware: [publicRateLimit, portalAuth, createTenant], authRequired: false },
    { method: "PUT", url: "/tenants/:id", middleware: [publicRateLimit, portalAuth, updateTenant], authRequired: false },
    { method: "DELETE", url: "/tenants/:id", middleware: [publicRateLimit, portalAuth, deactivateTenant], authRequired: false },
    { method: "PUT", url: "/preferences", middleware: [publicRateLimit, portalAuth, updatePreferences], authRequired: false }
  ]
};
