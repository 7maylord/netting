// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

/// @notice Plaintext model of Netting's payment and clearing rules and GroupBuy's tier rule, fuzzed by
///         medusa.
/// @dev NOT the deployed code. Encrypted values are plain uint64 here, because medusa cannot run
///      the Zama FHE mock (it needs Foundry-only cheatcodes). Keep the rules below in step with
///      src/Netting.sol and src/GroupBuy.sol by hand. The Foundry suite tests the real contracts.
///      Run: cd contracts/medusa && medusa fuzz  (solc >= 0.8.27 on PATH)
contract NettingModel {
    enum Status {
        None,
        Proposed,
        Active,
        Closed
    }

    /// `firm` is who really sits there. The real contract cannot see it, so no rule below may read
    /// it: only the checks do.
    struct Side {
        address firm;
        uint256 number;
        bool clears;
    }

    struct Invoice {
        Side creditor;
        Side debtor;
        Status status;
        uint64 original;
        uint64 outstanding;
    }

    struct Account {
        address firm;
        uint256 number;
        uint64 balance;
    }

    uint256 internal constant MAX_CYCLE = 16;
    uint256 internal constant GROUP = 3; // 16 in Netting; small here so that several groups fill up
    address[4] internal firms = [address(0x10000), address(0x20000), address(0x30000), address(0x40000)];

    Invoice[] internal invoices;
    Account[] internal accounts;
    uint256 internal junk = 1000; // numbers that belong to nobody; the firms have 1 to 4
    uint256 internal moneyIn;
    uint256 internal moneyOut;

    // Ghost: each firm's net position (owed to it, minus owed by it, plus its balances), updated only
    // by accept, close, deposit and withdraw. Paying and clearing must never move it (INV-4, CLR-4).
    mapping(address => int256) internal ghostNet;

    // ------------------------------------------------------------- Netting rules (msg.sender = firm)

    /// A dishonest firm can put a made-up number on its side, but not another firm's: those are secret.
    function issue(uint8 debtorIdx, uint64 amount, bool honest, bool clears) external {
        address debtor = firms[debtorIdx % 4]; // can be the caller itself, through two wallets
        invoices.push();
        Invoice storage a = invoices[invoices.length - 1];
        a.creditor = Side(msg.sender, honest ? _number(msg.sender) : ++junk, clears);
        a.debtor.firm = debtor;
        a.status = Status.Proposed;
        (a.original, a.outstanding) = (amount, amount);
    }

    function accept(uint256 id, bool honest, bool clears) external {
        Invoice storage a = _get(id);
        require(msg.sender == a.debtor.firm && a.status == Status.Proposed);
        a.debtor = Side(msg.sender, honest ? _number(msg.sender) : ++junk, clears);
        a.status = Status.Active;
        _ghost(a, int256(uint256(a.outstanding)));
    }

    function close(uint256 id) external {
        Invoice storage a = _get(id);
        require(msg.sender == a.creditor.firm && a.status == Status.Active);
        a.status = Status.Closed;
        _ghost(a, -int256(uint256(a.outstanding)));
    }

    /// Netting allows one account for each wallet. A firm with two wallets can open two, and send the
    /// same number both times.
    function openAccount() external {
        require(accounts.length < 8);
        uint256 number = _number(msg.sender);
        uint256 n = accounts.length;
        for (uint256 i = n - n % GROUP; i < n; ++i) {
            if (accounts[i].number == _number(msg.sender)) number = ++junk; // ACC-3
        }
        accounts.push(Account(msg.sender, number, 0));
    }

    function deposit(uint8 to, uint64 amount) external {
        Account storage a = accounts[to % accounts.length];
        require(moneyIn + amount <= type(uint64).max); // the token's supply
        a.balance += amount;
        moneyIn += amount;
        ghostNet[a.firm] += int256(uint256(amount));
    }

    function withdraw(uint8 from, uint64 amount) external {
        Account storage a = accounts[from % accounts.length];
        require(a.firm == msg.sender);
        uint64 out = amount < a.balance ? amount : a.balance;
        a.balance -= out;
        moneyOut += out;
        ghostNet[a.firm] -= int256(uint256(out));
    }

    /// Same steps as Netting.pay and _move, with the groups the payer names.
    function pay(uint256 id, uint8 fromGroup, uint8 toGroup, uint64 amount) external {
        Invoice storage a = _get(id);
        require(msg.sender == a.debtor.firm && a.status == Status.Active && accounts.length > 0);
        uint256 groups = (accounts.length - 1) / GROUP + 1;
        (uint256 from, uint256 to) = (fromGroup % groups, toGroup % groups);
        uint64 want = amount < a.outstanding ? amount : a.outstanding;
        (uint64 have,) = _balance(from, a.debtor.number);
        (, bool found) = _balance(to, a.creditor.number);
        uint64 moved = want <= have && found ? want : 0;
        _write(from, a.debtor.number, have - moved);
        (uint64 theirs,) = _balance(to, a.creditor.number);
        _write(to, a.creditor.number, theirs + moved);
        a.outstanding -= moved;
    }

    function setClearing(uint256 id, bool on) external {
        Invoice storage a = _get(id);
        if (a.creditor.firm == msg.sender) a.creditor.clears = on;
        else if (a.debtor.firm == msg.sender) a.debtor.clears = on;
        else revert();
    }

    /// Same checks as Netting.clear; `idx` picks invoices by index so loops are easy to hit. Who may
    /// call it (CLR-1) is left out: here everyone may, so more can go wrong.
    function clear(uint8[] calldata idx) external {
        uint256 k = idx.length;
        require(k >= 2 && k <= MAX_CYCLE && invoices.length > 0);
        uint256[] memory ids = new uint256[](k);
        for (uint256 i; i < k; ++i) {
            ids[i] = idx[i] % invoices.length;
        }

        uint64 m = type(uint64).max;
        bool linked = true;
        bool loop = true; // the truth, from the firms
        for (uint256 i; i < k; ++i) {
            for (uint256 j; j < i; ++j) {
                require(ids[j] != ids[i]);
            }
            Invoice storage a = invoices[ids[i]];
            Invoice storage b = invoices[ids[(i + 1) % k]];
            require(a.status == Status.Active && a.creditor.clears && a.debtor.clears);
            if (a.creditor.number != b.debtor.number) linked = false;
            if (a.creditor.firm != b.debtor.firm) loop = false;
            if (a.outstanding < m) m = a.outstanding;
        }
        if (!linked) m = 0;
        assert(loop || m == 0); // CLR-2: nothing comes off unless the firms really form a loop
        for (uint256 i; i < k; ++i) {
            invoices[ids[i]].outstanding -= m;
        }
    }

    // ------------------------------------------------------------- GroupBuy tier rule

    /// For any tiers GroupBuy.openPool accepts, a bigger pool total never gives a dearer unit
    /// price (L-1). `tierAt` mirrors the select loop in GroupBuy.close.
    function checkTierPriceNeverRises(uint64[3] calldata qty, uint64[3] calldata price, uint8 n, uint64 t1, uint64 t2)
        external
        pure
    {
        n = n % 3 + 1;
        for (uint256 i; i < n; ++i) {
            if (qty[i] == 0 || price[i] == 0 || price[i] > 1e12) return;
            if (i > 0 && (qty[i] <= qty[i - 1] || price[i] >= price[i - 1])) return; // openPool rule
        }
        if (t1 > t2) (t1, t2) = (t2, t1);
        uint256 a = _tierAt(qty, n, t1);
        uint256 b = _tierAt(qty, n, t2);
        assert(b >= a);
        if (a > 0) assert(price[b - 1] <= price[a - 1]);
    }

    // ------------------------------------------------------------- properties

    /// INV-4, CLR-4: paying and clearing never change any firm's net position.
    function property_netPositionConserved() external view returns (bool) {
        int256[4] memory net;
        for (uint256 i; i < invoices.length; ++i) {
            Invoice storage a = invoices[i];
            if (a.status != Status.Active) continue;
            net[_idx(a.creditor.firm)] += int256(uint256(a.outstanding));
            net[_idx(a.debtor.firm)] -= int256(uint256(a.outstanding));
        }
        for (uint256 i; i < accounts.length; ++i) {
            net[_idx(accounts[i].firm)] += int256(uint256(accounts[i].balance));
        }
        for (uint256 f; f < 4; ++f) {
            if (net[f] != ghostNet[firms[f]]) return false;
        }
        return true;
    }

    /// ACC-3: the accounts always add up to the money that came in and did not go out.
    function property_accountsAddUp() external view returns (bool) {
        uint256 sum;
        for (uint256 i; i < accounts.length; ++i) {
            sum += accounts[i].balance;
        }
        return sum == moneyIn - moneyOut;
    }

    /// INV-4 / CLR-2: no balance ever exceeds the original amount (no underflow wrap).
    function property_outstandingNeverAboveOriginal() external view returns (bool) {
        for (uint256 i; i < invoices.length; ++i) {
            if (invoices[i].outstanding > invoices[i].original) return false;
        }
        return true;
    }

    // ------------------------------------------------------------- internal

    function _get(uint256 id) internal view returns (Invoice storage) {
        require(invoices.length > 0);
        return invoices[id % invoices.length];
    }

    function _ghost(Invoice storage a, int256 d) internal {
        ghostNet[a.creditor.firm] += d;
        ghostNet[a.debtor.firm] -= d;
    }

    function _number(address f) internal view returns (uint256) {
        return _idx(f) + 1;
    }

    /// The balance of the account in `group` that holds `number`, or 0, and whether there is one.
    function _balance(uint256 group, uint256 number) internal view returns (uint64 value, bool found) {
        for (uint256 i = group * GROUP; i < (group + 1) * GROUP && i < accounts.length; ++i) {
            if (accounts[i].number == number) (value, found) = (accounts[i].balance, true);
        }
    }

    function _write(uint256 group, uint256 number, uint64 value) internal {
        for (uint256 i = group * GROUP; i < (group + 1) * GROUP && i < accounts.length; ++i) {
            if (accounts[i].number == number) accounts[i].balance = value;
        }
    }

    function _idx(address f) internal view returns (uint256) {
        for (uint256 i; i < 4; ++i) {
            if (firms[i] == f) return i;
        }
        revert();
    }

    function _tierAt(uint64[3] calldata qty, uint256 n, uint64 total) internal pure returns (uint256 t) {
        for (uint256 i; i < n; ++i) {
            if (total >= qty[i]) t = i + 1;
        }
    }
}
