// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.28;

import {VestingWallet} from "@openzeppelin/contracts/finance/VestingWallet.sol";
import {VestingWalletCliff} from "@openzeppelin/contracts/finance/VestingWalletCliff.sol";

/**
 * @title AferiFounderVesting — trava dos tokens de desempenho do fundador
 * @notice Os tokens da taxa de desempenho nascem aqui e saem aos poucos: nada durante a carência,
 *         depois em linha reta até o fim do prazo, contado do lançamento do programa. Quem recebe é o
 *         beneficiário, e só numa carteira com cadastro (KYC) vigente, como em toda transferência.
 * @dev `VestingWalletCliff` do OpenZeppelin, sem mudanças. O administrador do `AferiToken` não
 *      alcança estes tokens (`recover` recusa a trava).
 */
contract AferiFounderVesting is VestingWalletCliff {
    constructor(address beneficiary, uint64 start, uint64 duration, uint64 cliff)
        VestingWallet(beneficiary, start, duration)
        VestingWalletCliff(cliff)
    {}
}
