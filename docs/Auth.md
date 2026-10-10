{
    "id": 1,
    "version": 10,
    "name": "Super Admin",
    "email": "sa@ismartaccess.com",
    "enabled": true,
    "role": {
        "id": 1,
        "version": 5,
        "name": "Super Admin Role",
        "description": "Role for Super Admin User only. Cannot be assigned to any other user.",
        "roleType": "SYSTEM",
        "organizationId": 5,
        "organizationType": "SAAS",
        "predefined": true
    },
    "imageUrl": "1-1709620304072-download.jpg",
    "authorities": [
        "PERM_SUPER_ADMIN",
        "PERM_MANAGE_ADMINISTRATORS",
        "PERM_MANAGE_SYSTEM_ROLES",
        "PERM_CHANGE_USER_FUNCTION",
        "PERM_ORG_MANAGE_ORGANIZATION_USERS",
        "PERM_ORG_MANAGE_ORGANIZATION_ROLES",
        "PERM_INST_MANAGE_INSTALLATION_USERS",
        "PERM_INST_MANAGE_INSTALLATION_ROLES",
        "PERM_INST_MANAGE_GATEWAY",
        "PERM_INST_MANAGE_DEVICE",
        "PERM_INST_MANAGE_DEVICE_TEMPLATE",
        "PERM_INST_MANAGE_UPDATE",
        "PERM_INST_MANAGE_LAUNCHPAD",
        "PERM_INST_MANAGE_MODULE",
        "PERM_INST_MANAGE_MODULE_TEMPLATE",
        "PERM_INST_MANAGE_NETWORK_TEMPLATE",
        "PERM_INST_SYSTEM_EVENTS",
        "PERM_MANAGE_LOCATIONS",
        "PERM_MANAGE_API_KEYS",
        "PERM_INST_MANAGE_MODULE_TYPE",
        "PERM_INST_MANAGE_MODULE_GROUP",
        "PERM_ORG_MANAGE_SCHEDULE",
        "PERM_ORG_MANAGE_ACCESS_LEVEL",
        "PERM_ORG_MANAGE_ACCESSOR",
        "PERM_ORG_MANAGE_HOLIDAY",
        "PERM_ORG_MANAGE_GUEST_ACCESSOR",
        "PERM_ORG_MANAGE_MODULE_SETTINGS",
        "PERM_MANAGE_AUDIT_TRAIL",
        "PERM_MANAGE_UPDATE_LOGO",
        "PERM_MANAGE_REPORTS_ANALYTICS",
        "PERM_ORG_MANAGE_CHECK_ACCESS_LOG",
        "PERM_MANAGE_COMMAND_TEMPLATE",
        "PERM_MANAGE_SAAS_ORG",
        "PERM_MANAGE_COMPANY_ORG",
        "PERM_MANAGE_CLIENT_ORG"
    ],
    "userZoneLocationVO": {
        "companyList": [
            {
                "id": 6,
                "name": "sochiot-comp",
                "version": 2,
                "description": "something ",
                "serverUrl": "http://app.sochiot.com",
                "organizationType": {
                    "name": "COMPANY",
                    "displayName": "Company"
                },
                "icon": null,
                "consumers": [
                    {
                        "id": 7,
                        "name": "sochiot-app",
                        "version": 2,
                        "description": "something ",
                        "serverUrl": "http://app.sochiot.com",
                        "organizationType": {
                            "name": "CLIENT",
                            "displayName": "Client"
                        },
                        "icon": null,
                        "consumers": [],
                        "zoneVOS": [
                            {
                                "id": 1,
                                "name": "Noida",
                                "subZones": [
                                    {
                                        "id": 3,
                                        "name": "Central Noida",
                                        "subZones": [
                                            {
                                                "id": 5,
                                                "name": "Sector 75",
                                                "subZones": [],
                                                "parentId": 3,
                                                "locations": [
                                                    {
                                                        "id": 1,
                                                        "name": "Maxblis Whitehouse",
                                                        "country": "IN",
                                                        "state": "UP",
                                                        "locationType": {
                                                            "name": "BUILDING",
                                                            "displayName": "Building"
                                                        },
                                                        "lastUpdatedInMillis": 1673610650548
                                                    }
                                                ]
                                            },
                                            {
                                                "id": 7,
                                                "name": "sec 63",
                                                "subZones": [],
                                                "parentId": 3,
                                                "locations": [
                                                    {
                                                        "id": 2,
                                                        "name": "HCL sec 63",
                                                        "country": "IN",
                                                        "state": "UP",
                                                        "locationType": {
                                                            "name": "BUILDING",
                                                            "displayName": "Building"
                                                        },
                                                        "lastUpdatedInMillis": 1672736770907
                                                    },
                                                    {
                                                        "id": 37,
                                                        "name": "Solimo Office",
                                                        "country": "IN",
                                                        "state": "UP",
                                                        "locationType": {
                                                            "name": "BUILDING",
                                                            "displayName": "Building"
                                                        },
                                                        "lastUpdatedInMillis": 1752311594058
                                                    },
                                                    {
                                                        "id": 66,
                                                        "name": "M-2",
                                                        "country": "IN",
                                                        "state": "UP",
                                                        "locationType": {
                                                            "name": "BUILDING",
                                                            "displayName": "Building"
                                                        },
                                                        "lastUpdatedInMillis": 1789712569438
                                                    }
                                                ]
                                            },
                                            {
                                                "id": 16,
                                                "name": "Sector-74",
                                                "subZones": [],
                                                "parentId": 3,
                                                "locations": []
                                            },
                                            {
                                                "id": 20,
                                                "name": "ABC_Sector 135 ",
                                                "subZones": [],
                                                "parentId": 3,
                                                "locations": []
                                            },
                                            {
                                                "id": 22,
                                                "name": "Trident Embassy Sec1_Gr.Noida",
                                                "subZones": [],
                                                "parentId": 3,
                                                "locations": []
                                            },
                                            {
                                                "id": 27,
                                                "name": "NN Moulding",
                                                "subZones": [],
                                                "parentId": 3,
                                                "locations": []
                                            },
                                            {
                                                "id": 36,
                                                "name": "Ashish Manufacturing",
                                                "subZones": [],
                                                "parentId": 3,
                                                "locations": []
                                            }
                                        ],
                                        "parentId": 1,
                                        "locations": []
                                    },
                                    {
                                        "id": 15,
                                        "name": "D 28, Hosiery Complex, Phase 2",
                                        "subZones": [],
                                        "parentId": 1,
                                        "locations": [
                                            {
                                                "id": 5,
                                                "name": "NOIDA ELECTRONICS",
                                                "country": "IN",
                                                "state": "UP",
                                                "locationType": {
                                                    "name": "BUILDING",
                                                    "displayName": "Building"
                                                },
                                                "lastUpdatedInMillis": 1701856352697
                                            },
                                            {
                                                "id": 29,
                                                "name": "Laser Micromed",
                                                "country": "IN",
                                                "state": "UP",
                                                "locationType": {
                                                    "name": "BUILDING",
                                                    "displayName": "Building"
                                                },
                                                "lastUpdatedInMillis": 1744366007450
                                            }
                                        ]
                                    },
                                    {
                                        "id": 13,
                                        "name": "Okos Sector 88",
                                        "subZones": [],
                                        "parentId": 1,
                                        "locations": [
                                            {
                                                "id": 4,
                                                "name": "Okos Office",
                                                "country": "IN",
                                                "state": "UP",
                                                "locationType": {
                                                    "name": "BUILDING",
                                                    "displayName": "Building"
                                                },
                                                "lastUpdatedInMillis": 1711684183312
                                            }
                                        ]
                                    },
                                    {
                                        "id": 19,
                                        "name": "Daasnav",
                                        "subZones": [],
                                        "parentId": 1,
                                        "locations": [
                                            {
                                                "id": 9,
                                                "name": "Daasnav Solutions",
                                                "country": "IN",
                                                "state": "UP",
                                                "locationType": {
                                                    "name": "BUILDING",
                                                    "displayName": "Building"
                                                },
                                                "lastUpdatedInMillis": 1722055601866
                                            }
                                        ]
                                    },
                                    {
                                        "id": 23,
                                        "name": "Trident Embassy Sec 1_Gr.Noida",
                                        "subZones": [],
                                        "parentId": 1,
                                        "locations": [
                                            {
                                                "id": 11,
                                                "name": "Trident Embassy",
                                                "country": "IN",
                                                "state": "UP",
                                                "locationType": {
                                                    "name": "BUILDING",
                                                    "displayName": "Building"
                                                },
                                                "lastUpdatedInMillis": 1725270932291
                                            }
                                        ]
                                    },
                                    {
                                        "id": 24,
                                        "name": "chetna Fashion",
                                        "subZones": [],
                                        "parentId": 1,
                                        "locations": []
                                    },
                                    {
                                        "id": 26,
                                        "name": "Ecotech III, Greater Noida",
                                        "subZones": [],
                                        "parentId": 1,
                                        "locations": []
                                    },
                                    {
                                        "id": 29,
                                        "name": "NN_MOULDING",
                                        "subZones": [],
                                        "parentId": 1,
                                        "locations": [
                                            {
                                                "id": 15,
                                                "name": "NN Moulding",
                                                "country": "IN",
                                                "state": "UP",
                                                "locationType": {
                                                    "name": "BUILDING",
                                                    "displayName": "Building"
                                                },
                                                "lastUpdatedInMillis": 1729055392569
                                            }
                                        ]
                                    },
                                    {
                                        "id": 30,
                                        "name": "S B Electronics",
                                        "subZones": [],
                                        "parentId": 1,
                                        "locations": [
                                            {
                                                "id": 16,
                                                "name": "Ecotech III",
                                                "country": "IN",
                                                "state": "UP",
                                                "locationType": {
                                                    "name": "BUILDING",
                                                    "displayName": "Building"
                                                },
                                                "lastUpdatedInMillis": 1736759871674
                                            }
                                        ]
                                    },
                                    {
                                        "id": 31,
                                        "name": "Motherson_Factory",
                                        "subZones": [],
                                        "parentId": 1,
                                        "locations": [
                                            {
                                                "id": 17,
                                                "name": "Motherson",
                                                "country": "IN",
                                                "state": "UP",
                                                "locationType": {
                                                    "name": "BUILDING",
                                                    "displayName": "Building"
                                                },
                                                "lastUpdatedInMillis": 1731056578154
                                            }
                                        ]
                                    },
                                    {
                                        "id": 35,
                                        "name": "Wioska",
                                        "subZones": [],
                                        "parentId": 1,
                                        "locations": [
                                            {
                                                "id": 26,
                                                "name": "Wioska Mouldings Pvt. Ltd.",
                                                "country": "IN",
                                                "state": "UP",
                                                "locationType": {
                                                    "name": "BUILDING",
                                                    "displayName": "Building"
                                                },
                                                "lastUpdatedInMillis": 1741677872852
                                            }
                                        ]
                                    },
                                    {
                                        "id": 38,
                                        "name": "A-28 Sector-5",
                                        "subZones": [],
                                        "parentId": 1,
                                        "locations": [
                                            {
                                                "id": 33,
                                                "name": "A-28 SECTOR-5",
                                                "country": "IN",
                                                "state": "UP",
                                                "locationType": {
                                                    "name": "BUILDING",
                                                    "displayName": "Building"
                                                },
                                                "lastUpdatedInMillis": 1747889386448
                                            }
                                        ]
                                    },
                                    {
                                        "id": 39,
                                        "name": "SECTOR-80",
                                        "subZones": [],
                                        "parentId": 1,
                                        "locations": [
                                            {
                                                "id": 34,
                                                "name": "SECTOR-80",
                                                "country": "IN",
                                                "state": "UP",
                                                "locationType": {
                                                    "name": "BUILDING",
                                                    "displayName": "Building"
                                                },
                                                "lastUpdatedInMillis": 1748683094920
                                            }
                                        ]
                                    },
                                    {
                                        "id": 40,
                                        "name": "IKIO TECH",
                                        "subZones": [],
                                        "parentId": 1,
                                        "locations": [
                                            {
                                                "id": 36,
                                                "name": "IKIO SECTOR-156",
                                                "country": "IN",
                                                "state": "UP",
                                                "locationType": {
                                                    "name": "BUILDING",
                                                    "displayName": "Building"
                                                },
                                                "lastUpdatedInMillis": 1751519020754
                                            }
                                        ]
                                    },
                                    {
                                        "id": 41,
                                        "name": "Noida Extn",
                                        "subZones": [],
                                        "parentId": 1,
                                        "locations": [
                                            {
                                                "id": 38,
                                                "name": "gaur City",
                                                "country": "IN",
                                                "state": "UP",
                                                "locationType": {
                                                    "name": "BUILDING",
                                                    "displayName": "Building"
                                                },
                                                "lastUpdatedInMillis": 1752473809830
                                            }
                                        ]
                                    },
                                    {
                                        "id": 44,
                                        "name": "Namaminfra",
                                        "subZones": [],
                                        "parentId": 1,
                                        "locations": [
                                            {
                                                "id": 40,
                                                "name": "Namam infra",
                                                "country": "IN",
                                                "state": "UP",
                                                "locationType": {
                                                    "name": "BUILDING",
                                                    "displayName": "Building"
                                                },
                                                "lastUpdatedInMillis": 1756298418386
                                            }
                                        ]
                                    },
                                    {
                                        "id": 45,
                                        "name": "LIT India",
                                        "subZones": [],
                                        "parentId": 1,
                                        "locations": [
                                            {
                                                "id": 43,
                                                "name": "LIT India",
                                                "country": "IN",
                                                "state": "UP",
                                                "locationType": {
                                                    "name": "BUILDING",
                                                    "displayName": "Building"
                                                },
                                                "lastUpdatedInMillis": 1758514054111
                                            }
                                        ]
                                    },
                                    {
                                        "id": 48,
                                        "name": "PG Electroplast LTD",
                                        "subZones": [],
                                        "parentId": 1,
                                        "locations": [
                                            {
                                                "id": 55,
                                                "name": "PG Unit-3",
                                                "country": "IN",
                                                "state": "UP",
                                                "locationType": {
                                                    "name": "BUILDING",
                                                    "displayName": "Building"
                                                },
                                                "lastUpdatedInMillis": 1775901221288
                                            }
                                        ]
                                    }
                                ],
                                "parentId": null,
                                "locations": []
                            },
                            {
                                "id": 2,
                                "name": "Delhi",
                                "subZones": [
                                    {
                                        "id": 47,
                                        "name": "Servom Plastic",
                                        "subZones": [],
                                        "parentId": 2,
                                        "locations": [
                                            {
                                                "id": 54,
                                                "name": "Servom Plastic",
                                                "country": "IN",
                                                "state": "UP",
                                                "locationType": {
                                                    "name": "BUILDING",
                                                    "displayName": "Building"
                                                },
                                                "lastUpdatedInMillis": 1775900622211
                                            }
                                        ]
                                    }
                                ],
                                "parentId": null,
                                "locations": []
                            },
                            {
                                "id": 9,
                                "name": "gautam buddha nagar",
                                "subZones": [],
                                "parentId": null,
                                "locations": []
                            },
                            {
                                "id": 12,
                                "name": "FKD",
                                "subZones": [],
                                "parentId": null,
                                "locations": []
                            },
                            {
                                "id": 25,
                                "name": "Chetna Fashion",
                                "subZones": [],
                                "parentId": null,
                                "locations": [
                                    {
                                        "id": 12,
                                        "name": "chetna Fashion_Ghazibad",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1726826685092
                                    }
                                ]
                            },
                            {
                                "id": 32,
                                "name": "Ghazibad",
                                "subZones": [],
                                "parentId": null,
                                "locations": [
                                    {
                                        "id": 18,
                                        "name": "Maia Marvel",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1734600647626
                                    },
                                    {
                                        "id": 21,
                                        "name": "OZ_Air",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1740485619986
                                    },
                                    {
                                        "id": 41,
                                        "name": "Loha Mandi",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1757399436969
                                    },
                                    {
                                        "id": 42,
                                        "name": "Apollo Pipes",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1757654021036
                                    },
                                    {
                                        "id": 44,
                                        "name": "AG Synergy Pvt Ltd",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1758785286682
                                    },
                                    {
                                        "id": 45,
                                        "name": "Tycon Cables",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1760417482514
                                    },
                                    {
                                        "id": 46,
                                        "name": "AVRO Furniture-1",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1761303390160
                                    },
                                    {
                                        "id": 48,
                                        "name": "Bhojpur",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1762578622207
                                    },
                                    {
                                        "id": 47,
                                        "name": "Arihant kavi nagar",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1762578645006
                                    },
                                    {
                                        "id": 51,
                                        "name": "Windsor",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1769839299717
                                    },
                                    {
                                        "id": 52,
                                        "name": "Trueisense_Murad",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1774500743966
                                    },
                                    {
                                        "id": 57,
                                        "name": "Modern Mould",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1776676775964
                                    },
                                    {
                                        "id": 62,
                                        "name": "Vivsun Eng.",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1784878132889
                                    }
                                ]
                            },
                            {
                                "id": 21,
                                "name": " AG POWER SOLUTION",
                                "subZones": [],
                                "parentId": null,
                                "locations": [
                                    {
                                        "id": 10,
                                        "name": "PNB_Muradnagar_O",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1735967756451
                                    }
                                ]
                            },
                            {
                                "id": 18,
                                "name": "Testing",
                                "subZones": [],
                                "parentId": null,
                                "locations": [
                                    {
                                        "id": 7,
                                        "name": "Testing",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1739268048794
                                    }
                                ]
                            },
                            {
                                "id": 37,
                                "name": "Ashish_Manufacturing",
                                "subZones": [],
                                "parentId": null,
                                "locations": [
                                    {
                                        "id": 28,
                                        "name": "Ashish Manufacturing ",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1742902020608
                                    }
                                ]
                            },
                            {
                                "id": 43,
                                "name": "Greater Noida",
                                "subZones": [],
                                "parentId": null,
                                "locations": [
                                    {
                                        "id": 39,
                                        "name": "Jayanita",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1758282519251
                                    },
                                    {
                                        "id": 49,
                                        "name": "Jaynita-2",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1764653578976
                                    }
                                ]
                            },
                            {
                                "id": 46,
                                "name": "Lucknow",
                                "subZones": [],
                                "parentId": null,
                                "locations": [
                                    {
                                        "id": 50,
                                        "name": "Food Valley",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1766397878910
                                    }
                                ]
                            },
                            {
                                "id": 49,
                                "name": "Merrut",
                                "subZones": [],
                                "parentId": null,
                                "locations": [
                                    {
                                        "id": 56,
                                        "name": "Premier Packaging",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1776319801752
                                    }
                                ]
                            },
                            {
                                "id": 50,
                                "name": "Vivsun Engineering",
                                "subZones": [],
                                "parentId": null,
                                "locations": [
                                    {
                                        "id": 58,
                                        "name": "Vivsun Engineering",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1785216812513
                                    }
                                ]
                            },
                            {
                                "id": 58,
                                "name": "Gujarat",
                                "subZones": [
                                    {
                                        "id": 59,
                                        "name": " VALSAD",
                                        "subZones": [],
                                        "parentId": 58,
                                        "locations": [
                                            {
                                                "id": 64,
                                                "name": "Nobtech Enterprise",
                                                "country": "IN",
                                                "state": "GJ",
                                                "locationType": {
                                                    "name": "BUILDING",
                                                    "displayName": "Building"
                                                },
                                                "lastUpdatedInMillis": 1786451889454
                                            }
                                        ]
                                    }
                                ],
                                "parentId": null,
                                "locations": []
                            }
                        ],
                        "parentId": 6,
                        "lineOne": null,
                        "lineTwo": null,
                        "city": null,
                        "zipCode": null,
                        "country": null,
                        "state": null,
                        "active": true
                    }
                ],
                "zoneVOS": [],
                "parentId": 5,
                "lineOne": null,
                "lineTwo": null,
                "city": null,
                "zipCode": null,
                "country": null,
                "state": null,
                "active": true
            },
            {
                "id": 8,
                "name": "AG Power",
                "version": 0,
                "description": "AG Power",
                "serverUrl": null,
                "organizationType": {
                    "name": "COMPANY",
                    "displayName": "Company"
                },
                "icon": null,
                "consumers": [
                    {
                        "id": 9,
                        "name": "AG_POWER_DG",
                        "version": 0,
                        "description": "AG POWER",
                        "serverUrl": null,
                        "organizationType": {
                            "name": "CLIENT",
                            "displayName": "Client"
                        },
                        "icon": null,
                        "consumers": [],
                        "zoneVOS": [
                            {
                                "id": 33,
                                "name": "AG POWER",
                                "subZones": [],
                                "parentId": null,
                                "locations": [
                                    {
                                        "id": 22,
                                        "name": "Mar-2025",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1741067111433
                                    },
                                    {
                                        "id": 20,
                                        "name": "Jan_25",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1739523080330
                                    },
                                    {
                                        "id": 25,
                                        "name": "Lot-2",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1741670533035
                                    },
                                    {
                                        "id": 19,
                                        "name": "Lot-1",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1742380777040
                                    },
                                    {
                                        "id": 30,
                                        "name": "April-24",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1745229467246
                                    },
                                    {
                                        "id": 31,
                                        "name": "Scheduling",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1747373247329
                                    },
                                    {
                                        "id": 32,
                                        "name": "Lot-3",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1747804005843
                                    },
                                    {
                                        "id": 35,
                                        "name": "Lot-4",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1751275862097
                                    }
                                ]
                            }
                        ],
                        "parentId": 8,
                        "lineOne": null,
                        "lineTwo": null,
                        "city": null,
                        "zipCode": null,
                        "country": null,
                        "state": null,
                        "active": true
                    }
                ],
                "zoneVOS": [],
                "parentId": 5,
                "lineOne": null,
                "lineTwo": null,
                "city": null,
                "zipCode": null,
                "country": null,
                "state": null,
                "active": true
            },
            {
                "id": 10,
                "name": "AMI Polymer",
                "version": 0,
                "description": "Ami Polymer",
                "serverUrl": null,
                "organizationType": {
                    "name": "COMPANY",
                    "displayName": "Company"
                },
                "icon": null,
                "consumers": [
                    {
                        "id": 11,
                        "name": "Ami Polymer",
                        "version": 0,
                        "description": "Ami Polymer",
                        "serverUrl": null,
                        "organizationType": {
                            "name": "CLIENT",
                            "displayName": "Client"
                        },
                        "icon": null,
                        "consumers": [],
                        "zoneVOS": [
                            {
                                "id": 34,
                                "name": "Ami Polymer",
                                "subZones": [],
                                "parentId": null,
                                "locations": [
                                    {
                                        "id": 23,
                                        "name": "Kala plant",
                                        "country": "IN",
                                        "state": "DH",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1741078238674
                                    },
                                    {
                                        "id": 24,
                                        "name": "Masat plant",
                                        "country": "IN",
                                        "state": "DH",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1741078341054
                                    }
                                ]
                            }
                        ],
                        "parentId": 10,
                        "lineOne": null,
                        "lineTwo": null,
                        "city": null,
                        "zipCode": null,
                        "country": null,
                        "state": null,
                        "active": true
                    }
                ],
                "zoneVOS": [],
                "parentId": 5,
                "lineOne": null,
                "lineTwo": null,
                "city": null,
                "zipCode": null,
                "country": null,
                "state": null,
                "active": true
            },
            {
                "id": 12,
                "name": "Zomato",
                "version": 0,
                "description": "Zomata Metering",
                "serverUrl": null,
                "organizationType": {
                    "name": "COMPANY",
                    "displayName": "Company"
                },
                "icon": null,
                "consumers": [
                    {
                        "id": 14,
                        "name": "Zomato_NCR",
                        "version": 4,
                        "description": "Zomato BMS",
                        "serverUrl": null,
                        "organizationType": {
                            "name": "CLIENT",
                            "displayName": "Client"
                        },
                        "icon": null,
                        "consumers": [],
                        "zoneVOS": [
                            {
                                "id": 52,
                                "name": "Ghazibad_1",
                                "subZones": [],
                                "parentId": null,
                                "locations": [
                                    {
                                        "id": 59,
                                        "name": "STORE-1",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1781954362370
                                    }
                                ]
                            }
                        ],
                        "parentId": 12,
                        "lineOne": null,
                        "lineTwo": null,
                        "city": null,
                        "zipCode": null,
                        "country": null,
                        "state": null,
                        "active": true
                    },
                    {
                        "id": 15,
                        "name": "Zomato_Delhi",
                        "version": 2,
                        "description": "Delhi",
                        "serverUrl": null,
                        "organizationType": {
                            "name": "CLIENT",
                            "displayName": "Client"
                        },
                        "icon": null,
                        "consumers": [],
                        "zoneVOS": [
                            {
                                "id": 54,
                                "name": "East Delhi",
                                "subZones": [],
                                "parentId": null,
                                "locations": [
                                    {
                                        "id": 60,
                                        "name": "Store-2",
                                        "country": "IN",
                                        "state": "DL",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1781958002825
                                    }
                                ]
                            }
                        ],
                        "parentId": 12,
                        "lineOne": null,
                        "lineTwo": null,
                        "city": null,
                        "zipCode": null,
                        "country": null,
                        "state": null,
                        "active": true
                    }
                ],
                "zoneVOS": [],
                "parentId": 5,
                "lineOne": null,
                "lineTwo": null,
                "city": null,
                "zipCode": null,
                "country": null,
                "state": null,
                "active": true
            },
            {
                "id": 16,
                "name": "Hyperpure",
                "version": 0,
                "description": "Hyperpure of Zomato",
                "serverUrl": null,
                "organizationType": {
                    "name": "COMPANY",
                    "displayName": "Company"
                },
                "icon": null,
                "consumers": [
                    {
                        "id": 17,
                        "name": "Hyperpure_NCR",
                        "version": 0,
                        "description": "Hyperpure NCR",
                        "serverUrl": null,
                        "organizationType": {
                            "name": "CLIENT",
                            "displayName": "Client"
                        },
                        "icon": null,
                        "consumers": [],
                        "zoneVOS": [
                            {
                                "id": 55,
                                "name": "GGN",
                                "subZones": [],
                                "parentId": null,
                                "locations": [
                                    {
                                        "id": 61,
                                        "name": "Store-1",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1784264487205
                                    }
                                ]
                            }
                        ],
                        "parentId": 16,
                        "lineOne": null,
                        "lineTwo": null,
                        "city": null,
                        "zipCode": null,
                        "country": null,
                        "state": null,
                        "active": true
                    }
                ],
                "zoneVOS": [],
                "parentId": 5,
                "lineOne": null,
                "lineTwo": null,
                "city": null,
                "zipCode": null,
                "country": null,
                "state": null,
                "active": true
            },
            {
                "id": 18,
                "name": "Metro Disk",
                "version": 0,
                "description": "Metro_disk smart meter management",
                "serverUrl": null,
                "organizationType": {
                    "name": "COMPANY",
                    "displayName": "Company"
                },
                "icon": null,
                "consumers": [
                    {
                        "id": 19,
                        "name": "Metrodisk_NCR",
                        "version": 0,
                        "description": "NCR location ",
                        "serverUrl": null,
                        "organizationType": {
                            "name": "CLIENT",
                            "displayName": "Client"
                        },
                        "icon": null,
                        "consumers": [],
                        "zoneVOS": [
                            {
                                "id": 57,
                                "name": "Noida_elec city",
                                "subZones": [],
                                "parentId": null,
                                "locations": [
                                    {
                                        "id": 63,
                                        "name": "Noida- 63",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1785388249814
                                    }
                                ]
                            },
                            {
                                "id": 60,
                                "name": "Sector-76",
                                "subZones": [],
                                "parentId": null,
                                "locations": [
                                    {
                                        "id": 67,
                                        "name": "Sector-76",
                                        "country": "IN",
                                        "state": "UP",
                                        "locationType": {
                                            "name": "BUILDING",
                                            "displayName": "Building"
                                        },
                                        "lastUpdatedInMillis": 1791539394780
                                    }
                                ]
                            }
                        ],
                        "parentId": 18,
                        "lineOne": null,
                        "lineTwo": null,
                        "city": null,
                        "zipCode": null,
                        "country": null,
                        "state": null,
                        "active": true
                    }
                ],
                "zoneVOS": [],
                "parentId": 5,
                "lineOne": null,
                "lineTwo": null,
                "city": null,
                "zipCode": null,
                "country": null,
                "state": null,
                "active": true
            }
        ],
        "clientList": null,
        "zoneList": null,
        "locationList": null,
        "organizationName": "sochiot",
        "organizationType": "SAAS",
        "rootUser": true
    },
    "timeZoneIdVO": {
        "name": "Asia/Kolkata",
        "displayName": "+05:30 Asia/Kolkata"
    },
    "preferredZoneNodeId": 3,
    "preferredZoneNodeType": "ZONE",
    "organizationId": 5,
    "organizationName": "sochiot",
    "organizationType": "SAAS",
    "preferredLocationParentHierarchy": {
        "zoneNodeType": "ZONE",
        "nodeId": 3,
        "name": "Central Noida",
        "parent": {
            "id": 1,
            "name": "Noida",
            "type": "ZONE",
            "parent": {
                "id": 7,
                "name": "sochiot-app",
                "type": "CLIENT",
                "parent": {
                    "id": 6,
                    "name": "sochiot-comp",
                    "type": "COMPANY",
                    "parent": null
                }
            }
        }
    }
}