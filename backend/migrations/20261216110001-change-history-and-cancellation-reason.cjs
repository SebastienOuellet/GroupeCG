"use strict";

/**
 * Historique des modifications (append-only) des contrats et des factures :
 * qui, quand, quoi (champs avant/après), motif. Survit à la suppression d'un
 * contrat ou d'une facture (FK remises à null, la référence reste dans le résumé).
 *
 * Contrats : motif d'annulation obligatoire (code + précisions), date et auteur.
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable("ChangeHistories", {
      Id: { allowNull: false, autoIncrement: true, primaryKey: true, type: Sequelize.INTEGER },
      ContractId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: "Contracts", key: "Id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL"
      },
      InvoiceId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: "Invoices", key: "Id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL"
      },
      Action: { type: Sequelize.STRING, allowNull: false },
      Summary: { type: Sequelize.TEXT, allowNull: false },
      Changes: { type: Sequelize.JSONB, allowNull: true },
      Reason: { type: Sequelize.TEXT, allowNull: true },
      UserId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: "Users", key: "Id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL"
      },
      UserName: { type: Sequelize.STRING, allowNull: true },
      createdAt: { allowNull: false, type: Sequelize.DATE },
      updatedAt: { allowNull: false, type: Sequelize.DATE }
    });
    await queryInterface.addIndex("ChangeHistories", ["ContractId", "createdAt"], { name: "change_histories_contract_idx" });
    await queryInterface.addIndex("ChangeHistories", ["InvoiceId", "createdAt"], { name: "change_histories_invoice_idx" });

    await queryInterface.addColumn("Contracts", "CancellationReasonCode", { type: Sequelize.STRING, allowNull: true });
    await queryInterface.addColumn("Contracts", "CancellationReason", { type: Sequelize.TEXT, allowNull: true });
    await queryInterface.addColumn("Contracts", "CancelledAt", { type: Sequelize.DATE, allowNull: true });
    await queryInterface.addColumn("Contracts", "CancelledByUserId", {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: "Users", key: "Id" },
      onUpdate: "CASCADE",
      onDelete: "SET NULL"
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn("Contracts", "CancelledByUserId");
    await queryInterface.removeColumn("Contracts", "CancelledAt");
    await queryInterface.removeColumn("Contracts", "CancellationReason");
    await queryInterface.removeColumn("Contracts", "CancellationReasonCode");
    await queryInterface.dropTable("ChangeHistories");
  }
};
