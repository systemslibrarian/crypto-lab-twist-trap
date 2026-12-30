import {test,expect} from '@playwright/test';
const p=(1n<<61n)-1n,A=1206n,g=2070064602348809406n;
const mod=(n:bigint)=>((n%p)+p)%p;
const power=(n:bigint,e:bigint)=>{let x=mod(n),r=1n;for(;e>0n;e>>=1n,x=x*x%p)if(e&1n)r=r*x%p;return r};
/** Separate ladder implementation for rendered recovered scalar; no src import. */
function ladder(k:bigint,u:bigint):bigint|null{
 let x=1n,z=0n,X=u,Z=1n,flip=0n;
 for(let i=k.toString(2).length-1;i>=0;i--){const bit=k>>BigInt(i)&1n;flip^=bit;if(flip){[x,X]=[X,x];[z,Z]=[Z,z]}flip=bit;
  const a=mod(x+z),b=mod(x-z),c=mod(X+Z),d=mod(X-Z),aa=a*a%p,bb=b*b%p,diff=mod(aa-bb),da=d*a%p,cb=c*b%p;
  X=mod(da+cb)**2n%p;Z=u*(mod(da-cb)**2n%p)%p;
  x=aa*bb%p;z=diff*mod(aa+mod((A-2n)*power(4n,p-2n))*diff)%p;
 }
 if(flip){[x,X]=[X,x];[z,Z]=[Z,z]}
 return z===0n?null:x*power(z,p-2n)%p;
}
test('rendered twist residues and recovered scalar independently match the public x',async({page})=>{
 await page.goto('./');await page.locator('#twist-validation').selectOption('off');
 await page.getByRole('button',{name:'Run five twist queries'}).click();const out=page.locator('#twist-out');await expect(out).toContainText('ALARM',{timeout:45000});
 const text=await out.innerText(),rows=[...text.matchAll(/order (\d+): u (\d+) → x (\d+|O); α ≡ ±(\d+) \(mod (\d+)\)/g)];expect(rows).toHaveLength(5);
 const recovered=BigInt(text.match(/points: (\d+)\. Independently/)![1]);
 for(const row of rows){const order=BigInt(row[1]),u=BigInt(row[2]),answer=row[3]==='O'?null:BigInt(row[3]),residue=BigInt(row[4]);
  expect(ladder(recovered,u)).toBe(answer);
  expect([residue,(order-residue)%order]).toContain(recovered%order);
 }
 const publicX=BigInt(text.match(/Bob's public x=(\d+)/)![1]);expect(ladder(recovered,g)).toBe(publicX);
 await page.locator('#twist-validation').selectOption('on');await expect(out).toContainText('Retired');
 await page.getByRole('button',{name:'Send an on-curve order-4 point'}).click();await expect(page.locator('#cofactor-out')).toContainText('ON THE CURVE — AND LEAKING');
});

test('a secret that is a multiple of 109 is still recovered, from the answer O',async({page})=>{
 // The page draws α from 8 random bytes n as 2·(n/2 mod (q-1)/2)+1, so n = α-1 fixes α.
 const alpha=109n*1000001n;
 await page.addInitScript(bytes=>{
  const real=crypto.getRandomValues.bind(crypto);
  crypto.getRandomValues=(array=>{if(array instanceof Uint8Array&&array.length===8){array.set(bytes);return array}return real(array as never)}) as typeof crypto.getRandomValues;
 },[...Array(8)].map((_,i)=>Number((alpha-1n)>>BigInt(56-8*i)&255n)));
 await page.goto('./');await page.locator('#twist-validation').selectOption('off');
 await page.getByRole('button',{name:'Run five twist queries'}).click();const out=page.locator('#twist-out');
 await expect(out).toContainText('ALARM',{timeout:45000});
 await expect(out).toContainText(/order 109: u \d+ → x O; α ≡ ±0 \(mod 109\)/);
 const recovered=BigInt((await out.innerText()).match(/points: (\d+)\. Independently/)![1]);
 expect(ladder(recovered,g)).toBe(ladder(alpha,g));
});

test('a nonsquare coordinate can belong to the main curve', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('The coordinate x itself need not be a square.', {exact:false})).toBeVisible();
  const u = 3n;
  expect(power(u, (p - 1n) / 2n)).toBe(p - 1n);
  expect(power(mod(u**3n + A*u*u + u), (p - 1n) / 2n)).toBe(1n);
  await page.locator('#try-u').fill('3');
  await page.locator('#try-u-button').click();
  await expect(page.locator('#try-u-out')).toContainText('10884 mod p is a square: on E');
});
