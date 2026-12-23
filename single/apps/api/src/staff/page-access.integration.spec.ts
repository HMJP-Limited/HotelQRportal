import {randomUUID as id} from 'node:crypto';
import {it,expect} from 'vitest';
import {PrismaClient} from '@prisma/client';
import {Reflector} from '@nestjs/core';
import type {ExecutionContext} from '@nestjs/common';
import {RolesGuard} from '../auth/guards/roles.guard.js';
import {StaffController} from './staff.controller.js';
import {CheckController} from '../restaurant/check.controller.js';
import {myTasks,saveTasks,taskEdit} from './tasks.js';
import {staffPageAccess} from './page-access.js';

it('binds tasks to a current hotel assignment with scoped edits, audit, immediate revocation and no cashier escalation',async()=>{
 const db=new PrismaClient();
 try{
 await db.$transaction(async tx=>{
 const p=id(),other=id(),outlet=id(),elsewhere=id(),assignment=id();
 const person=(role:string,outletId?:string)=>({id:id(),name:role,email:id()+'@example.invalid',propertyId:p,roles:[{role,propertyId:p,outletId}]});
 const owner=person('group_admin'), user=person('runner',outlet);
 await tx.property.createMany({data:[{id:p,name:'Grant QA'},{id:other,name:'Other'}]});
 for(const oid of [outlet,elsewhere])await tx.outlet.create({data:{id:oid,propertyId:p,type:'restaurant',nameI18n:{en:'Test'}}});
 for(const actor of [owner,user])await tx.user.create({data:{id:actor.id,name:actor.name,email:actor.email,propertyId:p,roleAssignments:{create:{id:actor===owner?id():assignment,...actor.roles[0]}}}});
 const input=taskEdit.parse({path:'/kds',tasks:['kitchen.items'],role:'runner',userId:user.id,assignmentId:assignment,outletId:outlet,revision:0,reason:'Cover a station'});
 expect(()=>taskEdit.parse({...input,tasks:['cashier']})).toThrow();
 expect(await myTasks(tx,user)).toEqual([]);
 await expect(saveTasks(tx,user,p,input)).rejects.toThrow();
 await expect(saveTasks(tx,owner,other,input)).rejects.toThrow();
 await expect(saveTasks(tx,owner,p,{...input,path:'/finance',tasks:['finance.read']})).rejects.toThrow();
 await expect(saveTasks(tx,owner,p,{...input,path:'/runner'})).rejects.toThrow();
 await expect(saveTasks(tx,owner,p,{...input,outletId:elsewhere})).rejects.toThrow();
 await saveTasks(tx,owner,p,input);
 await expect(saveTasks(tx,owner,p,input)).rejects.toThrow(/changed/);
 const panel=await staffPageAccess(tx,owner,p,'standard','/kds');
 expect(panel.assignments[0].tasks).toEqual(['kitchen.items']);
 expect((await staffPageAccess(tx,owner,p,'standard','/runner')).assignments[0].tasks).toEqual([]);
 await expect(staffPageAccess(tx,user,p)).rejects.toThrow();
 const grants=await myTasks(tx,user);
 const authorize=(handler:(...args:never[])=>unknown,place:string,Class:typeof StaffController|typeof CheckController=StaffController)=>new RolesGuard(new Reflector(),tx as PrismaClient).canActivate({
  getClass:()=>Class,getHandler:()=>handler,switchToHttp:()=>({getRequest:()=>({user:{...user,grants},params:{id:place,outletId:place},routeOptions:{url:Class===StaffController?'/api/v1/staff/outlet/:id/kds':'/api/v1/staff/outlets/:outletId/checks'}})})
 } as unknown as ExecutionContext);
 await expect(authorize(StaffController.prototype.getKds,outlet)).resolves.toBe(true);
 await expect(authorize(StaffController.prototype.getKds,elsewhere)).rejects.toThrow();
 await expect(authorize(StaffController.prototype.acceptOrder,outlet)).rejects.toThrow();
 await expect(authorize(CheckController.prototype.pay,outlet,CheckController)).rejects.toThrow();
 await saveTasks(tx,owner,p,{...input,path:'/all-orders',tasks:['orders.read'],revision:1});
 await saveTasks(tx,owner,p,{...input,tasks:[],revision:2});
 expect((await myTasks(tx,user))[0].tasks).toEqual(['orders.read']);
 expect(await tx.auditLog.count({where:{propertyId:p,action:'staff.page_access.changed'}})).toBe(3);
 await tx.roleAssignment.delete({where:{id:assignment}});
 expect(await myTasks(tx,user)).toEqual([]);
 throw new Error('test-rollback');
 }).catch(e=>{if(e.message!=='test-rollback')throw e});
 }finally{await db.$disconnect()}
});
