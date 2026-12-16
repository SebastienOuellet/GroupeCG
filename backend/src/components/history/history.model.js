import { DataTypes } from "sequelize";

/**
 * Une ligne d'historique : action, résumé lisible, champs modifiés
 * (`Changes` : [{ field, label, before, after }]), motif éventuel et auteur.
 * Append-only : rattachée à un contrat et/ou une facture ; les FK passent à
 * null si l'un d'eux est supprimé, la ligne reste (le résumé garde la référence).
 */
export default (sequelize) => {
  const ChangeHistory = sequelize.define(
    "ChangeHistory",
    {
      Id: {
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
        type: DataTypes.INTEGER
      },
      ContractId: {
        type: DataTypes.INTEGER
      },
      InvoiceId: {
        type: DataTypes.INTEGER
      },
      Action: {
        type: DataTypes.STRING,
        allowNull: false
      },
      Summary: {
        type: DataTypes.TEXT,
        allowNull: false
      },
      Changes: {
        type: DataTypes.JSONB
      },
      Reason: {
        type: DataTypes.TEXT
      },
      UserId: {
        type: DataTypes.INTEGER
      },
      /** Nom (ou courriel) de l'auteur au moment de l'action : reste lisible même si l'utilisateur change ou disparaît. */
      UserName: {
        type: DataTypes.STRING
      }
    },
    {
      sequelize,
      modelName: "ChangeHistory",
      tableName: "ChangeHistories"
    }
  );

  ChangeHistory.associate = (db) => {
    ChangeHistory.belongsTo(db.Contract, { foreignKey: "ContractId", as: "Contract", constraints: false });
    ChangeHistory.belongsTo(db.Invoice, { foreignKey: "InvoiceId", as: "Invoice", constraints: false });
  };

  return ChangeHistory;
};
