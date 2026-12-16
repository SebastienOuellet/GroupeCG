import { DataTypes } from "sequelize";

/**
 * Versement d'un contrat : une part (%) du montant à payer, due à une date.
 * Montant d'un versement non payé = calculé sur le paiement en cours ;
 * PaidAmount fige le montant reçu au moment où il est marqué payé.
 */
export default (sequelize) => {
  const ContractInstallment = sequelize.define(
    "ContractInstallment",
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
      SortOrder: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      },
      DueDate: {
        type: DataTypes.DATEONLY,
        allowNull: false
      },
      Percent: {
        type: DataTypes.DECIMAL(5, 2),
        allowNull: false
      },
      PaidAt: {
        type: DataTypes.DATEONLY
      },
      PaidAmount: {
        type: DataTypes.DECIMAL(10, 2)
      }
    },
    {
      sequelize,
      modelName: "ContractInstallment",
      tableName: "ContractInstallments"
    }
  );

  ContractInstallment.associate = (db) => {
    ContractInstallment.belongsTo(db.Contract, { foreignKey: "ContractId", as: "Contract" });
  };

  return ContractInstallment;
};
