import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { Keypair, PublicKey } from "@solana/web3.js";
import { assert } from "chai";
import { BasicBank } from "../target/types/basic_bank";

describe("basic_bank", () => {
  // Configure the client to use the local cluster.
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.basicBank as Program<BasicBank>;

  const bankAccount = Keypair.generate();
  const signer = provider.wallet;
  const depoositAmount = new anchor.BN(1_000_000_000); // 1 SOL
  const withdrawAmount = new anchor.BN(500_000_000); // 0.5 SOL

  const [userAccountPDA] = PublicKey.findProgramAddressSync(
    [Buffer.from("user_account"), signer.publicKey.toBuffer()],
    program.programId,
  );

  it("Initializes the bank account", async () => {
    const tx = await program.methods
      .initialize()
      .accounts({
        bank: bankAccount.publicKey,
        payer: signer.publicKey,
      })
      .signers([bankAccount])
      .rpc();
    console.log("Initialize transaction signature", tx);

    const bankData = await program.account.bank.fetch(bankAccount.publicKey);

    assert.equal(bankData.totalDeposits.toString(), "0");
  });

  it("Creates a user account", async () => {
    const tx = await program.methods
      .createUserAccount()
      .accountsPartial({
        bank: bankAccount.publicKey,
        userAccount: userAccountPDA,
        user: signer.publicKey,
      })
      .rpc();
    console.log("Create user account transaction signature", tx);

    const userAccountData = await program.account.userAccount.fetch(
      userAccountPDA,
    );

    assert.equal(userAccountData.owner.toString(), signer.publicKey.toString());
    assert.equal(userAccountData.balance.toString(), "0");
  });

  it("Deposits funds into the bank", async () => {
    const initialUserBalance = await provider.connection.getBalance(
      signer.publicKey,
    );
    const initialBankBalance = await provider.connection.getBalance(
      bankAccount.publicKey,
    );

    console.log(`Initial user SOL balance: ${initialUserBalance / 1e9} SOL`);
    console.log(`Initial bank SOL balance: ${initialBankBalance / 1e9} SOL`);

    // deposit
    const tx = await program.methods
      .deposit(depoositAmount)
      .accountsPartial({
        bank: bankAccount.publicKey,
        userAccount: userAccountPDA,
        user: signer.publicKey,
      })
      .rpc();

    console.log("Deposit transaction signature", tx);

    // get user's account balance
    const userAccountData = await program.account.userAccount.fetch(
      userAccountPDA,
    );

    assert.equal(userAccountData.balance.toString(), depoositAmount.toString());

    const bankData = await program.account.bank.fetch(bankAccount.publicKey);

    assert.equal(bankData.totalDeposits.toString(), depoositAmount.toString());

    // get final SOL balance
    const finalUserBalance = await provider.connection.getBalance(
      signer.publicKey,
    );
    const finalBankBalance = await provider.connection.getBalance(
      bankAccount.publicKey,
    );

    console.log(`Final user SOL balance: ${finalUserBalance / 1e9} SOL`);
    console.log(`Final bank SOL balance: ${finalBankBalance / 1e9} SOL`);

    assert.isTrue(finalBankBalance > initialBankBalance);
    assert.isTrue(
      finalUserBalance < initialUserBalance - Number(depoositAmount),
    );
    assert.isTrue(
      finalUserBalance > initialUserBalance - Number(depoositAmount) - 10000,
    );
  });

  it("Retrieves user balance", async () => {
    const balance = await program.methods
      .getBalance()
      .accountsPartial({
        bank: bankAccount.publicKey,
        userAccount: userAccountPDA,
        user: signer.publicKey,
      })
      .view();

    assert.equal(balance.toString(), depoositAmount.toString());
    console.log(`User balance: ${Number(balance) / 1e9}`);
  });

  it("Withdraws funds from the bank", async () => {
    const userAccountData = await program.account.userAccount.fetch(
      userAccountPDA,
    );
    const initialBalance = userAccountData.balance;

    const initialUserBalance = await provider.connection.getBalance(
      signer.publicKey,
    );
    const initialBankBalance = await provider.connection.getBalance(
      bankAccount.publicKey,
    );

    console.log(`Initial user SOL balance: ${initialUserBalance / 1e9} SOL`);
    console.log(`Initial bank SOL balance: ${initialBankBalance / 1e9} SOL`);

    // withdraw
    const tx = await program.methods
      .withdraw(withdrawAmount)
      .accountsPartial({
        bank: bankAccount.publicKey,
        userAccount: userAccountPDA,
        user: signer.publicKey,
      })
      .rpc();

    console.log("Withdraw transaction signature", tx);

    // get the new balance
    const updatedUserAccountData = await program.account.userAccount.fetch(
      userAccountPDA,
    );
    const newBalance = updatedUserAccountData.balance;

    const expectedBalance = initialBalance.sub(withdrawAmount);
    assert.equal(newBalance.toString(), expectedBalance.toString());

    const bankData = await program.account.bank.fetch(bankAccount.publicKey);
    assert.equal(bankData.totalDeposits.toString(), expectedBalance.toString());

    const finalUserBalance = await provider.connection.getBalance(
      signer.publicKey,
    );
    const finalBankBalance = await provider.connection.getBalance(
      bankAccount.publicKey,
    );

    console.log(`Final user SOL balance: ${finalUserBalance / 1e9} SOL`);
    console.log(`Final bank SOL balance: ${finalBankBalance / 1e9} SOL`);

    assert.isTrue(
      finalBankBalance < initialBankBalance + Number(withdrawAmount),
    );
    assert.isTrue(finalUserBalance > initialUserBalance - 10000);
    assert.isTrue(finalBankBalance <= initialBankBalance);
  });

  it("Prevents users from withdrawing more than their balance", async () => {
    const excessiveWithdrawAmount = new anchor.BN(2_000_000_000); // 2 SOL

    try {
      await program.methods
        .withdraw(excessiveWithdrawAmount)
        .accountsPartial({
          bank: bankAccount.publicKey,
          userAccount: userAccountPDA,
          user: signer.publicKey,
        })
        .rpc();
      assert.fail("Should have thrown an error for insufficient balance");
    } catch (err) {
      const errorMsg = err.error.errorMessage;
      assert.isTrue(
        errorMsg.includes("Insufficent funds in the bank account") ||
          errorMsg.includes("0x7d3"),
      );
    }
  });
});
