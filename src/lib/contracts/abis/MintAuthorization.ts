// Generated from the GunplaCardV2 Foundry artifact.
export const MINT_ABI = [
  {
    "type": "function",
    "name": "mintAuthorized",
    "inputs": [
      {
        "name": "uri",
        "type": "string",
        "internalType": "string"
      },
      {
        "name": "traits",
        "type": "tuple",
        "internalType": "struct GunplaCard.CardTraits",
        "components": [
          {
            "name": "name",
            "type": "string",
            "internalType": "string"
          },
          {
            "name": "series",
            "type": "string",
            "internalType": "string"
          },
          {
            "name": "faction",
            "type": "string",
            "internalType": "string"
          },
          {
            "name": "pilotName",
            "type": "string",
            "internalType": "string"
          },
          {
            "name": "rarity",
            "type": "uint8",
            "internalType": "uint8"
          },
          {
            "name": "armorType",
            "type": "uint8",
            "internalType": "uint8"
          },
          {
            "name": "hp",
            "type": "uint16",
            "internalType": "uint16"
          },
          {
            "name": "primaryWeapon",
            "type": "string",
            "internalType": "string"
          },
          {
            "name": "primaryDamage",
            "type": "uint16",
            "internalType": "uint16"
          },
          {
            "name": "secondaryWeapon",
            "type": "string",
            "internalType": "string"
          },
          {
            "name": "secondaryDamage",
            "type": "uint16",
            "internalType": "uint16"
          },
          {
            "name": "tertiaryWeapon",
            "type": "string",
            "internalType": "string"
          },
          {
            "name": "tertiaryDamage",
            "type": "uint16",
            "internalType": "uint16"
          },
          {
            "name": "specialAttack",
            "type": "string",
            "internalType": "string"
          },
          {
            "name": "specialDamage",
            "type": "uint16",
            "internalType": "uint16"
          },
          {
            "name": "repaintColor",
            "type": "string",
            "internalType": "string"
          },
          {
            "name": "decalId",
            "type": "string",
            "internalType": "string"
          }
        ]
      },
      {
        "name": "permit",
        "type": "tuple",
        "internalType": "struct GunplaCardV2.Permit",
        "components": [
          {
            "name": "id",
            "type": "bytes32",
            "internalType": "bytes32"
          },
          {
            "name": "deadline",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "signature",
            "type": "bytes",
            "internalType": "bytes"
          }
        ]
      },
      {
        "name": "route",
        "type": "uint8",
        "internalType": "enum GunplaCardV2.Route"
      },
      {
        "name": "tier",
        "type": "uint8",
        "internalType": "uint8"
      },
      {
        "name": "proof",
        "type": "bytes32[]",
        "internalType": "bytes32[]"
      },
      {
        "name": "expectedPrice",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [
      {
        "name": "tokenId",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "mintDigest",
    "inputs": [
      {
        "name": "recipient",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "uri",
        "type": "string",
        "internalType": "string"
      },
      {
        "name": "traits",
        "type": "tuple",
        "internalType": "struct GunplaCard.CardTraits",
        "components": [
          {
            "name": "name",
            "type": "string",
            "internalType": "string"
          },
          {
            "name": "series",
            "type": "string",
            "internalType": "string"
          },
          {
            "name": "faction",
            "type": "string",
            "internalType": "string"
          },
          {
            "name": "pilotName",
            "type": "string",
            "internalType": "string"
          },
          {
            "name": "rarity",
            "type": "uint8",
            "internalType": "uint8"
          },
          {
            "name": "armorType",
            "type": "uint8",
            "internalType": "uint8"
          },
          {
            "name": "hp",
            "type": "uint16",
            "internalType": "uint16"
          },
          {
            "name": "primaryWeapon",
            "type": "string",
            "internalType": "string"
          },
          {
            "name": "primaryDamage",
            "type": "uint16",
            "internalType": "uint16"
          },
          {
            "name": "secondaryWeapon",
            "type": "string",
            "internalType": "string"
          },
          {
            "name": "secondaryDamage",
            "type": "uint16",
            "internalType": "uint16"
          },
          {
            "name": "tertiaryWeapon",
            "type": "string",
            "internalType": "string"
          },
          {
            "name": "tertiaryDamage",
            "type": "uint16",
            "internalType": "uint16"
          },
          {
            "name": "specialAttack",
            "type": "string",
            "internalType": "string"
          },
          {
            "name": "specialDamage",
            "type": "uint16",
            "internalType": "uint16"
          },
          {
            "name": "repaintColor",
            "type": "string",
            "internalType": "string"
          },
          {
            "name": "decalId",
            "type": "string",
            "internalType": "string"
          }
        ]
      },
      {
        "name": "id",
        "type": "bytes32",
        "internalType": "bytes32"
      },
      {
        "name": "deadline",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "bytes32",
        "internalType": "bytes32"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "mintSigner",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "address",
        "internalType": "address"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "redeemed",
    "inputs": [
      {
        "name": "",
        "type": "bytes32",
        "internalType": "bytes32"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "bool",
        "internalType": "bool"
      }
    ],
    "stateMutability": "view"
  }
] as const;
