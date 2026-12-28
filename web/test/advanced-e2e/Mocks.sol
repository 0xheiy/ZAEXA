// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;
import {CosignedOrder, Execution, Order, Cosignature} from "src/Structs.sol";
import {OrderLib} from "src/lib/OrderLib.sol";
import {IExchangeAdapter} from "src/interface/IExchangeAdapter.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
contract Tok { string public symbol; uint8 public decimals; mapping(address=>uint) public balanceOf; mapping(address=>mapping(address=>uint)) public allowance;
  constructor(string memory s,uint8 d){symbol=s;decimals=d;}
  function mint(address to,uint a) external {balanceOf[to]+=a;}
  function approve(address s,uint a) external returns(bool){allowance[msg.sender][s]=a;return true;}
  function transfer(address to,uint a) external returns(bool){balanceOf[msg.sender]-=a;balanceOf[to]+=a;return true;}
  function transferFrom(address f,address to,uint a) external returns(bool){allowance[f][msg.sender]-=a;balanceOf[f]-=a;balanceOf[to]+=a;return true;} }
// آداپتورِ آزمون: ورودی را می‌بلعد و همان‌قدر که آزمون بگوید خروجی می‌دهد (نقشِ بازار)
contract MockAdapter is IExchangeAdapter { function delegateSwap(bytes32,uint256,CosignedOrder memory co,Execution memory x) external override {
  uint out=abi.decode(x.data,(uint)); Tok(co.order.input.token).transfer(address(0xdead),co.order.input.amount);
  if(co.order.output.token==address(0)) Bank(payable(x.target)).give(out); else Tok(co.order.output.token).mint(address(this),out); } }
contract Bank { receive() external payable {} function give(uint a) external {(bool ok,)=msg.sender.call{value:a}("");require(ok);} }
contract Hasher { function cos(Cosignature memory c) external pure returns(bytes32){return OrderLib.hash(c);} function ord(Order memory o) external pure returns(bytes32){return OrderLib.hash(o);} }
// کیفِ ۷۷۰۲ که امضای خامِ همان کلید را قبول دارد / ندارد
contract Good7702 { function isValidSignature(bytes32 h,bytes calldata s) external view returns(bytes4){return ECDSA.recover(h,s)==address(this)?bytes4(0x1626ba7e):bytes4(0xffffffff);} }
contract Bad7702 { function isValidSignature(bytes32 h,bytes calldata s) external view returns(bytes4){return ECDSA.recover(keccak256(abi.encode(h,address(this))),s)==address(this)?bytes4(0x1626ba7e):bytes4(0xffffffff);} }
