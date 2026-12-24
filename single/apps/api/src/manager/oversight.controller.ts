import {batch,recordTax,taxLedger} from './oversight-tax.js';
import {pulse} from "./oversight-pulse.js";
import {BadRequestException,Body,ConflictException,Controller,ForbiddenException,Get,Header,Headers,Param,ParseUUIDPipe,Post,Put,Query,UseGuards} from '@nestjs/common';
import { Prisma,PrismaClient } from '@prisma/client';
import { Temporal } from '@js-temporal/polyfill';
import {z} from 'zod';
import {AuthService} from '../auth/auth.service.js';
import {JwtAuthGuard} from '../auth/guards/jwt-auth.guard.js';
import {CurrentUser,type StaffUserData as Actor} from '../common/decorators/request.decorators.js';
import {ZodValidationPipe} from '../common/pipes/zod-validation.pipe.js';
import {outletSelect,summary} from '../finance/pos-summary.js';
import {orderChanges,changeHistoryPage} from '../order/order-change-history.js';

const areas=['transactions','god','tax','prepare','file','nrs','export'] as const;
type Area=typeof areas[number];
const settings=z.strictObject({profile:z.enum(['default','supervisor','director','custom']),grants:z.array(z.enum(areas)).max(7),revision:z.number().int().nonnegative()});
type Settings=z.infer<typeof settings>;
const input=z.strictObject({area:z.enum(['transactions','god','tax']),from:z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/),to:z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/),staff:z.uuid().optional(),outlet:z.uuid().optional(),shift:z.uuid().optional()});
type Tx=Prisma.TransactionClient;
const admin=(a:Actor,p:string)=>!a.lockedStation&&a.roles.some(r=>r.propertyId===p&&!r.outletId&&r.role==='group_admin');
function guard(ok:unknown):asserts ok{if(!ok)throw new ForbiddenException('This view is outside your assigned access.')}
async function profile(tx:Tx,p:string,u:string){
 const [r]=await tx.$queryRaw<{settings:Settings;revision:number}[]>`select settings,revision from oversight_access where property_id=${p} and user_id=${u}`;
 return r?{...r.settings,revision:r.revision}:{profile:'default' as const,grants:[] as Area[],revision:0}
}
export function permits(role:string,config:Settings,area:Area){
 if(role==='group_admin')return true;
 if(config.grants.includes(area))return true;
 if(config.profile==='custom')return false;
 const kind=config.profile==='default'?role:config.profile;
 if(kind==='supervisor')return area==='transactions';
 if(['director','manager','property_admin','accountant'].includes(kind)){
 if(area==='prepare')return kind==='accountant';
 return ['transactions','god','export'].includes(area)||area==='tax'&&['accountant','director','property_admin'].includes(kind)
 }
 return false
}
function instant(text:string,zone:string){
 try{return new Date(Temporal.PlainDateTime.from(text).toZonedDateTime(zone,{disambiguation:'reject'}).epochMilliseconds)}
 catch{throw new BadRequestException('Choose valid hotel-local times.')}
}
@Controller('api/v1/staff/oversight/:propertyId')
@UseGuards(JwtAuthGuard)
export class OversightController{
 constructor(private db:PrismaClient,private auth:AuthService){}
 private async scope(a:Actor,p:string){
 const roles=a.roles.filter(r=>r.propertyId===p);
 guard(!a.lockedStation&&roles.length);
 const config=await profile(this.db,p,a.id);
 const full=(key:Area)=>roles.some(r=>!r.outletId&&permits(r.role,config,key));
 const sites=await this.db.outlet.findMany({where:{propertyId:p,...(!roles.some(r=>!r.outletId)&&{id:{in:roles.flatMap(r=>r.outletId??[])}})},select:outletSelect});
 const allowed=(key:Area)=>sites.filter(s=>roles.some(r=>(!r.outletId||r.outletId===s.id)&&permits(r.role,config,key)));
 return {sites,allowed,full}
 }
 @Get('permissions/:user')
 async permissions(@CurrentUser() a:Actor,@Param('propertyId',ParseUUIDPipe)p:string,@Param('user',ParseUUIDPipe)u:string){
 guard(admin(a,p));return profile(this.db,p,u)
 }
 @Put('permissions/:user')
 async change(@CurrentUser() a:Actor,@Param('propertyId',ParseUUIDPipe)p:string,@Param('user',ParseUUIDPipe)u:string,@Body(new ZodValidationPipe(settings))b:Settings,@Headers('x-step-up-token')token?:string){
 guard(admin(a,p)&&a.id!==u);
 if(!this.auth.verifyStepUp(token,a.id))throw new ForbiddenException({error:{code:'STEP_UP_REQUIRED',message:'Verify the reporting access change.'}});
 return this.db.$transaction(async tx=>{
 guard(await tx.roleAssignment.count({where:{propertyId:p,userId:u}}));
 const before=await profile(tx,p,u);
 if(before.revision!==b.revision)throw new ConflictException('Access changed. Refresh first.');
 const n=await tx.$executeRaw`insert into oversight_access(property_id,user_id,settings) values(${p},${u},${JSON.stringify(b)}::jsonb) on conflict(property_id,user_id) do update set settings=excluded.settings,revision=oversight_access.revision+1 where oversight_access.revision=${b.revision}`;
 if(!n)throw new ConflictException();
 await tx.auditLog.create({data:{propertyId:p,actorId:a.id,actorType:'staff',targetType:'user',targetId:u,action:'oversight.permissions',before,after:b}});
 return profile(tx,p,u)
 })
 }
 @Get('access')
 @Header('Cache-Control','private, no-store')
 async access(@CurrentUser()a:Actor,@Param('propertyId',ParseUUIDPipe)p:string){
 const {allowed}=await this.scope(a,p);
 return Object.fromEntries(['transactions','god','tax'].map(k=>[k,allowed(k as Area).length>0]))
 }
 @Get('options/:area')
 @Header('Cache-Control','private, no-store')
 async options(@CurrentUser()a:Actor,@Param('propertyId',ParseUUIDPipe)p:string,@Param('area')key:Area){
 guard(['transactions','god','tax'].includes(key));
 const {allowed,full}=await this.scope(a,p);const sites=allowed(key);guard(sites.length);
 const ids=sites.map(s=>s.id);
 const staff=await this.db.roleAssignment.findMany({where:{propertyId:p,OR:[{outletId:null},{outletId:{in:ids}}]},select:{user:{select:{id:true,name:true}}},distinct:['userId']});
 const shifts=await this.db.staffShift.findMany({where:{propertyId:p,OR:[{outletId:null},{outletId:{in:ids}}],status:{not:'cancelled'},startsAt:{lte:new Date()}},orderBy:{startsAt:'desc'},take:300,select:{id:true,userId:true,startsAt:true,endsAt:true,outletId:true}});
 return {zone:sites[0]!.property.timeZone,staff:staff.map(s=>s.user),shifts,full:full(key),outlets:sites.map(s=>({id:s.id,name:(s.nameI18n as {en?:string}).en||s.id})),rights:areas.filter(k=>full(k)||k==='export'&&sites.every(s=>allowed(k).some(o=>o.id===s.id)))}
 }
 @Get('history/:id')
 @Header('Cache-Control','private, no-store')
 async history(@CurrentUser()a:Actor,@Param('propertyId',ParseUUIDPipe)p:string,@Param('id',ParseUUIDPipe)id:string,@Query('page',new ZodValidationPipe(changeHistoryPage))page:number){
 const {allowed}=await this.scope(a,p);
 const order=await this.db.order.findFirst({where:{id,propertyId:p,outletId:{in:allowed('transactions').map(s=>s.id)},isSynthetic:false},select:{id:true,propertyId:true,currency:true}});
 guard(order);return orderChanges(this.db,order,page)
 }
 @Post('register')
 async register(@CurrentUser()a:Actor,@Param('propertyId',ParseUUIDPipe)p:string,@Body(new ZodValidationPipe(batch))b:z.infer<typeof batch>){
 const {full}=await this.scope(a,p);
 guard(full('tax'));return this.db.$transaction(tx=>recordTax(tx,p,a.id,b.rows,full('prepare'),full('file')),{timeout:20000})
 }
 @Get('report')
 @Header('Cache-Control','private, no-store')
 async report(@CurrentUser()a:Actor,@Param('propertyId',ParseUUIDPipe)p:string,@Query(new ZodValidationPipe(input))b:z.infer<typeof input>){
 const {allowed,full}=await this.scope(a,p);
 const sites=allowed(b.area).filter(s=>!b.outlet||s.id===b.outlet);guard(sites.length);
 const zone=sites[0]!.property.timeZone,ids=sites.map(s=>s.id);
 let start=instant(b.from,zone),end=instant(b.to,zone);
 if(b.shift){
 const shift=await this.db.staffShift.findFirst({where:{id:b.shift,propertyId:p,status:{not:'cancelled'}}});
 guard(shift&&shift.userId===b.staff&&(!shift.outletId||shift.outletId===b.outlet));start=shift.startsAt;end=shift.endsAt
 }
 if(+end<=+start||+end-+start>370*86400000)throw new BadRequestException('Choose a period of up to 370 days.');
 if(b.staff)guard(await this.db.roleAssignment.count({where:{propertyId:p,userId:b.staff,OR:[{outletId:null},{outletId:{in:ids}}]}}));
 const w={start,end,scope:'hotel',operator:b.staff,timed:true,oversight:true};
 return this.db.$transaction(async tx=>{
 const result=await summary(tx,sites,w);
 if(b.area==='tax'){
 guard(!b.staff&&!b.shift);
 const whole=full('tax')&&!b.outlet;
 return {...result,shifts:[],register:whole?await taxLedger(tx,p,zone,start,end):null}
 }
 const shifts=await tx.tillShift.findMany({where:{businessDay:{propertyId:p,outletId:{in:ids}},cashierId:b.staff,openedAt:{lt:end},OR:[{closedAt:null},{closedAt:{gte:start}}]},select:{cashierId:true,registerName:true,openedAt:true,closedAt:true,openingMinor:true,expectedMinor:true,countedMinor:true,businessDay:{select:{outletId:true,status:true}}}});
 return {...result,shifts,...(b.area==='god'&&{pulse:await pulse(tx,sites,start,end,full('god')&&!b.outlet,b.staff)})}
 },{timeout:30000,isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead})
 }
}
