import '../server/env.mjs';
import {createInterface} from 'node:readline/promises';
import {Writable} from 'node:stream';
import {createUser} from '../server/auth.mjs';
import {db} from '../server/store.mjs';

if(!process.stdin.isTTY)throw new Error('Spusť tento příkaz v interaktivním terminálu; hesla nepředávej jako argument.');
let muted=false;const output=new Writable({write(chunk,encoding,done){if(!muted)process.stdout.write(chunk);done();}});
const input=createInterface({input:process.stdin,output,terminal:true});
try{
  const username=process.argv[2]||await input.question('Uživatelské jméno / email: ');
  process.stdout.write('Heslo (nejméně 12 znaků, skryté zadávání): ');muted=true;const password=await input.question('');
  muted=false;process.stdout.write('\nPotvrď heslo: ');muted=true;const confirm=await input.question('');muted=false;process.stdout.write('\n');
  if(password!==confirm)throw new Error('Hesla se neshodují.');
  const user=await createUser(username,password);console.log(`Účet ${user.username} vytvořen. Heslo je uložené pouze jako scrypt hash.`);
}catch(error){console.error(error.message);process.exitCode=1;}finally{input.close();db.close();}
