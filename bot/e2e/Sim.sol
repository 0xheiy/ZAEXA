// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/* Local test only - never deployed. A small, honest AMM (constant product, 0.3% or the
   given fee tier) behind the same interfaces the real routers and quoters use, a token
   that can refuse to be sold, WETH9 semantics and Multicall3's aggregate3. The contract
   under test is the real contracts/src/SwapExecutor.sol. */

contract SimToken {
    string public name; string public symbol; uint8 public decimals;
    address public trap;            // transfers into this address revert: a honeypot
    uint256 public taxBps;          // burned on every transfer
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    constructor(string memory s, uint8 d) { name = s; symbol = s; decimals = d; }
    function setTax(uint256 b) external { taxBps = b; }
    function mint(address to, uint256 a) external { balanceOf[to] += a; }
    function setTrap(address t) external { trap = t; }
    function approve(address s, uint256 a) external returns (bool) { allowance[msg.sender][s] = a; return true; }
    function _move(address f, address t, uint256 a) internal {
        require(trap == address(0) || t != trap, "TRANSFER_BLOCKED");
        require(balanceOf[f] >= a, "balance");
        balanceOf[f] -= a; balanceOf[t] += a - (a * taxBps) / 10000;
    }
    function transfer(address t, uint256 a) external returns (bool) { _move(msg.sender, t, a); return true; }
    function transferFrom(address f, address t, uint256 a) external returns (bool) {
        require(allowance[f][msg.sender] >= a, "allowance");
        if (allowance[f][msg.sender] != type(uint256).max) allowance[f][msg.sender] -= a;
        _move(f, t, a); return true;
    }
}

contract SimWETH {
    string public constant name = "Wrapped Ether"; string public constant symbol = "WETH"; uint8 public constant decimals = 18;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    receive() external payable { deposit(); }
    function deposit() public payable { balanceOf[msg.sender] += msg.value; }
    function withdraw(uint256 a) external {
        require(balanceOf[msg.sender] >= a, "balance"); balanceOf[msg.sender] -= a;
        (bool ok, ) = msg.sender.call{value: a}(""); require(ok, "send");
    }
    function approve(address s, uint256 a) external returns (bool) { allowance[msg.sender][s] = a; return true; }
    function transfer(address t, uint256 a) external returns (bool) { return transferFrom(msg.sender, t, a); }
    function transferFrom(address f, address t, uint256 a) public returns (bool) {
        require(balanceOf[f] >= a, "balance");
        if (f != msg.sender && allowance[f][msg.sender] != type(uint256).max) { require(allowance[f][msg.sender] >= a, "allowance"); allowance[f][msg.sender] -= a; }
        balanceOf[f] -= a; balanceOf[t] += a; return true;
    }
}

interface IT { function balanceOf(address) external view returns (uint256); function transfer(address, uint256) external returns (bool); function transferFrom(address, address, uint256) external returns (bool); }

contract SimDex {
    struct Pool { uint256 a; uint256 b; }                       // a = reserve of the lower address
    mapping(bytes32 => Pool) public pools;
    mapping(address => bool) public deafToSells;                // the quoter refuses this token as input
    bool public strict; function setStrict(bool v) external { strict = v; }
    function id(address x, address y, uint24 fee) public pure returns (bytes32) { return x < y ? keccak256(abi.encode(x, y, fee)) : keccak256(abi.encode(y, x, fee)); }
    function setPool(address x, address y, uint24 fee, uint256 rx, uint256 ry) external { pools[id(x, y, fee)] = x < y ? Pool(rx, ry) : Pool(ry, rx); }
    function setDeaf(address t, bool v) external { deafToSells[t] = v; }
    function amountOut(address tin, address tout, uint24 fee, uint256 amt) public view returns (uint256) {
        Pool memory p = pools[id(tin, tout, fee)];
        (uint256 ri, uint256 ro) = tin < tout ? (p.a, p.b) : (p.b, p.a);
        require(ri > 0 && ro > 0, "no pool"); require(!deafToSells[tin], "deaf");
        uint256 x = amt * (1_000_000 - fee); return (x * ro) / (ri * 1_000_000 + x);
    }
    function _swap(address tin, address tout, uint24 fee, uint256 amt, address to, uint256 min) internal returns (uint256 o) {
        uint256 had = IT(tin).balanceOf(address(this)); require(IT(tin).transferFrom(msg.sender, address(this), amt));
        uint256 got = IT(tin).balanceOf(address(this)) - had;
        require(!strict || got == amt, "IIA");                  // V3 pools refuse a transfer that arrives short
        amt = got; o = amountOut(tin, tout, fee, amt); require(o >= min, "min"); require(IT(tout).transfer(to, o));
        Pool storage p = pools[id(tin, tout, fee)];
        if (tin < tout) { p.a += amt; p.b -= o; } else { p.b += amt; p.a -= o; }
    }
    // --- Uniswap V2 router shape ---
    function getAmountsOut(uint256 amt, address[] calldata path) external view returns (uint256[] memory r) { r = new uint256[](2); r[0] = amt; r[1] = amountOut(path[0], path[1], 3000, amt); }
    function swapExactTokensForTokens(uint256 amt, uint256 min, address[] calldata path, address to, uint256) external returns (uint256[] memory r) { r = new uint256[](2); r[0] = amt; r[1] = _swap(path[0], path[1], 3000, amt, to, min); }
    // --- QuoterV2 and SwapRouter02 shapes ---
    struct Q { address tokenIn; address tokenOut; uint256 amountIn; uint24 fee; uint160 limit; }
    function quoteExactInputSingle(Q calldata q) external view returns (uint256, uint160, uint32, uint256) { return (amountOut(q.tokenIn, q.tokenOut, q.fee, q.amountIn), 0, 0, 0); }
    struct P { address tokenIn; address tokenOut; uint24 fee; address recipient; uint256 amountIn; uint256 min; uint160 limit; }
    function exactInputSingle(P calldata p) external payable returns (uint256) { return _swap(p.tokenIn, p.tokenOut, p.fee, p.amountIn, p.recipient, p.min); }
}

contract SimMulticall {
    struct Call { address target; bool allowFailure; bytes callData; }
    struct Result { bool success; bytes returnData; }
    function aggregate3(Call[] calldata c) external payable returns (Result[] memory r) {
        r = new Result[](c.length);
        for (uint256 i = 0; i < c.length; i++) {
            (r[i].success, r[i].returnData) = c[i].target.call(c[i].callData);
            require(r[i].success || c[i].allowFailure, "Multicall3: call failed");
        }
    }
    struct CallV { address target; bool allowFailure; uint256 value; bytes callData; }
    function aggregate3Value(CallV[] calldata c) external payable returns (Result[] memory r) {
        r = new Result[](c.length); uint256 sum;
        for (uint256 i = 0; i < c.length; i++) {
            sum += c[i].value; (r[i].success, r[i].returnData) = c[i].target.call{value: c[i].value}(c[i].callData);
            require(r[i].success || c[i].allowFailure, "Multicall3: call failed");
        }
        require(msg.value == sum, "Multicall3: value mismatch");
    }
}
