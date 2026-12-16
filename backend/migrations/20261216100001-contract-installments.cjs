"use strict";

/**
 * Versements (paiements partiels) d'un contrat : dates et parts en %, copiées
 * du calendrier par défaut (Settings.payment_schedule) à la création, modifiables
 * par contrat. PaidAt / PaidAmount figent un versement payé.
 * Les contrats existants n'en ont pas : ils restent en paiement unique.
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable("ContractInstallments", {
      Id: { allowNull: false, autoIncrement: true, primaryKey: true, type: Sequelize.INTEGER },
      ContractId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: "Contracts", key: "Id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE"
      },
      SortOrder: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      DueDate: { type: Sequelize.DATEONLY, allowNull: false },
      Percent: { type: Sequelize.DECIMAL(5, 2), allowNull: false },
      PaidAt: { type: Sequelize.DATEONLY, allowNull: true },
      PaidAmount: { type: Sequelize.DECIMAL(10, 2), allowNull: true },
      createdAt: { allowNull: false, type: Sequelize.DATE },
      updatedAt: { allowNull: false, type: Sequelize.DATE }
    });
    await queryInterface.addIndex("ContractInstallments", ["ContractId"], { name: "contract_installments_contract_idx" });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable("ContractInstallments");
  }
};
