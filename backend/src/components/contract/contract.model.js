import { DataTypes } from "sequelize";
import { CONTRACT_STATUS } from "./contract.constants.js";

export default (sequelize) => {
  const Contract = sequelize.define(
    "Contract",
    {
      Id: {
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
        type: DataTypes.INTEGER
      },
      Reference: {
        type: DataTypes.STRING,
        allowNull: false,
        unique: true
      },
      ContractNumber: {
        type: DataTypes.INTEGER,
        allowNull: false,
        unique: true
      },
      ClientId: {
        type: DataTypes.INTEGER,
        allowNull: false
      },
      ServiceAddressId: {
        type: DataTypes.INTEGER,
        allowNull: false
      },
      RouteId: {
        type: DataTypes.INTEGER
      },
      /** Position dans la route (1, 2, 3…). null = pas encore placé : affiché à la fin. Modifié seulement via PUT /route/:id/sequence. */
      RouteSequence: {
        type: DataTypes.INTEGER
      },
      SeasonStartYear: {
        type: DataTypes.INTEGER,
        allowNull: false
      },
      StartDate: {
        type: DataTypes.DATEONLY,
        allowNull: false
      },
      EndDate: {
        type: DataTypes.DATEONLY,
        allowNull: false
      },
      /** Sous-total avant taxes = somme des lignes (Items), recalculé par le service. */
      Price: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false
      },
      Status: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: CONTRACT_STATUS.DRAFT
      },
      RenewedFromContractId: {
        type: DataTypes.INTEGER
      },
      RenewalNoticeSentAt: {
        type: DataTypes.DATE
      },
      Notes: {
        type: DataTypes.TEXT
      },
      /** Motif d'annulation (CANCELLATION_REASON), obligatoire pour annuler ; remis à null si le contrat est réactivé (l'historique le garde). */
      CancellationReasonCode: {
        type: DataTypes.STRING
      },
      /** Précisions sur le motif (obligatoires pour « Autre »). */
      CancellationReason: {
        type: DataTypes.TEXT
      },
      CancelledAt: {
        type: DataTypes.DATE
      },
      CancelledByUserId: {
        type: DataTypes.INTEGER
      },
      /** Service suspendu (impayé) : le contrat reste actif mais l'adresse est sautée pendant les tournées. */
      ServiceSuspendedAt: {
        type: DataTypes.DATE
      },
      ServiceSuspendedReason: {
        type: DataTypes.TEXT
      },
      /** Route d'où l'adresse a été retirée à la suspension : elle y est remise à la reprise. */
      SuspendedFromRouteId: {
        type: DataTypes.INTEGER
      }
    },
    {
      sequelize,
      modelName: "Contract",
      tableName: "Contracts"
    }
  );

  Contract.associate = (db) => {
    Contract.belongsTo(db.Client, { foreignKey: "ClientId", as: "Client" });
    Contract.belongsTo(db.ServiceAddress, { foreignKey: "ServiceAddressId", as: "ServiceAddress" });
    Contract.belongsTo(db.Route, { foreignKey: "RouteId", as: "Route" });
    Contract.belongsTo(db.Contract, { foreignKey: "RenewedFromContractId", as: "RenewedFrom" });
    Contract.hasMany(db.Invoice, { foreignKey: "ContractId", as: "Invoices" });
    Contract.hasMany(db.ContractItem, { foreignKey: "ContractId", as: "Items" });
    Contract.hasMany(db.ContractInstallment, { foreignKey: "ContractId", as: "Installments" });
  };

  return Contract;
};
