import type { ConnectorDefinition } from "../types";

export { alchemyConnectorDefinition } from "./alchemy";
export { coindeskConnectorDefinition } from "./coindesk";
export { cryptoPricesConnectorDefinition } from "./cryptoprices";
export { newsConnectorDefinition } from "./news";
export { solDefiConnectorDefinition } from "./sol-defi";

import { alchemyConnectorDefinition } from "./alchemy";
import { coindeskConnectorDefinition } from "./coindesk";
import { cryptoPricesConnectorDefinition } from "./cryptoprices";
import { newsConnectorDefinition } from "./news";
import { solDefiConnectorDefinition } from "./sol-defi";

export const exampleConnectorRegistry: ConnectorDefinition[] = [
	alchemyConnectorDefinition,
	coindeskConnectorDefinition,
	cryptoPricesConnectorDefinition,
	newsConnectorDefinition,
	solDefiConnectorDefinition,
];
