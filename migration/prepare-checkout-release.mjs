// Generates a single atomic migration only. No connection to a live database.
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const id=process.argv[2];
if(!id||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)){
 console.error('Supply the verified PhonixPayTaxes account UUID as the only argument. See DEPLOY_THIS_UPDATE.md.');process.exit(1);
}
const root=new URL('./',import.meta.url);
const files=['17-tax-destination-setup.sql','18-tax-routing-candidate.sql','19-guest-checkout-candidate.sql','20-stock-notifications-candidate.sql'];
const content=await Promise.all(files.map(f=>readFile(new URL(f,root),'utf8')));
const setup=`DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM phonix_private.v2_accounts WHERE auth_user_id='${id}'::uuid AND lower(username)='phonixpaytaxes' AND phonix_private.v2_account_available(auth_user_id)) THEN RAISE EXCEPTION 'Verified tax account missing or inactive'; END IF; END $$;\nINSERT INTO phonix_private.v2_tax_destination(id,owner_id) VALUES(1,'${id}'::uuid);`;
const result=['-- Apply only once after isolated tests and backup.','BEGIN;',content[0],setup,...content.slice(1),'COMMIT;'].join('\n\n');
const target=new URL('checkout-release-generated.sql',root);
await writeFile(target,result,{flag:'wx'});
console.log('Created',fileURLToPath(target));
