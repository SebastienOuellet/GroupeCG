import { DataTypes } from "sequelize";

/**
 * Versement d'un contrat, ou d'une facture de service (InvoiceId) : une part
 * (%) du montant à payer, due à une date. Exactement un des deux propriétaires.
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
        type: DataTypes.INTEGER
      },
      /** Facture de service (les versements d'un contrat sont rattachés au contrat). */
      InvoiceId: {
        type: DataTypes.INTEGER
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
    ContractInstallment.belongsTo(db.Invoice, { foreignKey: "InvoiceId", as: "Invoice" });
  };

  return ContractInstallment;
};
