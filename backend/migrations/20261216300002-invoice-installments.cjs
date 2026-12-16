"use strict";

/**
 * Versements sur les factures de service : la table des versements sert aux
 * deux. Un versement appartient soit à un contrat (ContractId), soit à une
 * facture de service (InvoiceId) ; jamais aux deux.
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    // SQL direct : changeColumn avec `references` laisse le NOT NULL et duplique la clé étrangère
    await queryInterface.sequelize.query(`ALTER TABLE "ContractInstallments" ALTER COLUMN "ContractId" DROP NOT NULL`);
    await queryInterface.addColumn("ContractInstallments", "InvoiceId", {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: "Invoices", key: "Id" },
      onUpdate: "CASCADE",
      onDelete: "CASCADE"
    });
    await queryInterface.addIndex("ContractInstallments", ["InvoiceId"], { name: "contract_installments_invoice_idx" });
    await queryInterface.sequelize.query(
      `ALTER TABLE "ContractInstallments" ADD CONSTRAINT "contract_installments_one_owner"
       CHECK (("ContractId" IS NULL) <> ("InvoiceId" IS NULL))`
    );
  },

  down: async (queryInterface) => {
    await queryInterface.sequelize.query(`ALTER TABLE "ContractInstallments" DROP CONSTRAINT "contract_installments_one_owner"`);
    await queryInterface.sequelize.query(`DELETE FROM "ContractInstallments" WHERE "ContractId" IS NULL`);
    await queryInterface.removeIndex("ContractInstallments", "contract_installments_invoice_idx");
    await queryInterface.removeColumn("ContractInstallments", "InvoiceId");
    await queryInterface.sequelize.query(`ALTER TABLE "ContractInstallments" ALTER COLUMN "ContractId" SET NOT NULL`);
  }
};
