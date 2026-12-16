"use strict";

/**
 * Connexion du portail client par lien envoyé au courriel du contrat
 * (remplace référence + numéro de contrat, trop faciles à deviner).
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable("PortalLoginLinks", {
      Id: { allowNull: false, autoIncrement: true, primaryKey: true, type: Sequelize.INTEGER },
      ContractId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: "Contracts", key: "Id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE"
      },
      TokenHash: { type: Sequelize.STRING(64), allowNull: false, unique: true },
      Email: { type: Sequelize.STRING, allowNull: false },
      ExpiresAt: { type: Sequelize.DATE, allowNull: false },
      UsedAt: { type: Sequelize.DATE, allowNull: true },
      RequestIp: { type: Sequelize.STRING, allowNull: true },
      UsedIp: { type: Sequelize.STRING, allowNull: true },
      createdAt: { allowNull: false, type: Sequelize.DATE },
      updatedAt: { allowNull: false, type: Sequelize.DATE }
    });
    await queryInterface.addIndex("PortalLoginLinks", ["ContractId", "createdAt"]);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable("PortalLoginLinks");
  }
};
