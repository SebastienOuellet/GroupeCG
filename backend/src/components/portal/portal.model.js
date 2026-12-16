import { DataTypes } from "sequelize";

/**
 * Lien de connexion au portail envoyé par courriel : usage unique, durée courte.
 * Seule l'empreinte SHA-256 du jeton est gardée — une fuite de la table ne
 * permet pas de se connecter.
 */
export default (sequelize) => {
  const PortalLoginLink = sequelize.define(
    "PortalLoginLink",
    {
      Id: {
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
        type: DataTypes.INTEGER
      },
      ContractId: {
        type: DataTypes.INTEGER,
        allowNull: false
      },
      TokenHash: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true
      },
      /** Courriel auquel le lien a été envoyé (preuve de possession, utile pour la signature). */
      Email: {
        type: DataTypes.STRING,
        allowNull: false
      },
      ExpiresAt: {
        type: DataTypes.DATE,
        allowNull: false
      },
      UsedAt: {
        type: DataTypes.DATE
      },
      RequestIp: {
        type: DataTypes.STRING
      },
      UsedIp: {
        type: DataTypes.STRING
      }
    },
    {
      sequelize,
      modelName: "PortalLoginLink",
      tableName: "PortalLoginLinks"
    }
  );

  PortalLoginLink.associate = (db) => {
    PortalLoginLink.belongsTo(db.Contract, { foreignKey: "ContractId", as: "Contract" });
  };

  return PortalLoginLink;
};
