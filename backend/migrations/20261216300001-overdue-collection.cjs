"use strict";

/**
 * Gestion des impayés.
 *  - Contracts : service suspendu (date, motif) ; SuspendedFromRouteId garde la
 *    route d'où l'adresse a été retirée, pour l'y remettre à la reprise.
 *  - Invoices : suivi des rappels de paiement par courriel. ReminderDueDate est
 *    l'échéance visée par les rappels : quand l'échéance change (versement
 *    suivant), le compteur repart à zéro.
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn("Contracts", "ServiceSuspendedAt", { type: Sequelize.DATE, allowNull: true });
    await queryInterface.addColumn("Contracts", "ServiceSuspendedReason", { type: Sequelize.TEXT, allowNull: true });
    await queryInterface.addColumn("Contracts", "SuspendedFromRouteId", {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: "Routes", key: "Id" },
      onUpdate: "CASCADE",
      onDelete: "SET NULL"
    });
    await queryInterface.addColumn("Invoices", "ReminderCount", { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 });
    await queryInterface.addColumn("Invoices", "LastReminderAt", { type: Sequelize.DATE, allowNull: true });
    await queryInterface.addColumn("Invoices", "ReminderDueDate", { type: Sequelize.DATEONLY, allowNull: true });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn("Invoices", "ReminderDueDate");
    await queryInterface.removeColumn("Invoices", "LastReminderAt");
    await queryInterface.removeColumn("Invoices", "ReminderCount");
    await queryInterface.removeColumn("Contracts", "SuspendedFromRouteId");
    await queryInterface.removeColumn("Contracts", "ServiceSuspendedReason");
    await queryInterface.removeColumn("Contracts", "ServiceSuspendedAt");
  }
};
