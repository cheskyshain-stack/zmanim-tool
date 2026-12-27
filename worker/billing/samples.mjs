// Fictional office records used only by the isolated demonstration and tests.
import { addDays } from './calendar.mjs';

export function seedSamples(ledger, actor) {
    let sequence=0;
    const today=ledger.office(actor).today;
    const day=n=>addDays(today,n);
    const add=(type,fields)=>ledger.command(actor,{key:'example_'+(++sequence),type,...fields}).id;
    const household=name=>add('household',{name});
    const bill=(householdId,fund,description,amount,offset)=>add('invoice',{
        householdId,fund,description,amount,date:day(Math.min(-1,offset-14)),due:day(offset),
    });
    const green=household('Green, Moshe & Lea');
    const dues=bill(green,'bais','Membership dues',12000,-15);
    bill(green,'building','Building fund pledge',18000,14);
    add('payment',{householdId:green,fund:'bais',amount:5000,method:'check',reference:'DEMO-101',
        date:day(-8),allocations:[{invoiceId:dues,amount:5000}]});
    const weiss=household('Weiss, David');
    const membership=bill(weiss,'bais','Membership dues',18000,-6);
    const kiddush=bill(weiss,'bais','Kiddush sponsorship',3600,-6);
    const building=bill(weiss,'building','Building fund pledge',1800,-6);
    const rav=bill(weiss,'ravs','Ravs Fund pledge',3600,-6);
    const paid={householdId:weiss,date:day(-3)};
    add('payment',{...paid,fund:'bais',amount:5400,method:'check',reference:'DW-001',
        allocations:[{invoiceId:membership,amount:5400}]});
    add('payment',{...paid,fund:'bais',amount:16200,method:'cash',reference:'DW-002',
        allocations:[{invoiceId:membership,amount:12600},{invoiceId:kiddush,amount:3600}]});
    add('split',{...paid,method:'check',reference:'DW-003',amount:5400,parts:[
        {fund:'building',amount:1800,allocations:[{invoiceId:building,amount:1800}]},
        {fund:'ravs',amount:3600,allocations:[{invoiceId:rav,amount:3600}]},
    ]});
    const klein=household('Klein, Shmuel');
    bill(klein,'chasunah','Wedding fund pledge',36000,-42);
    bill(klein,'bais','Seats',25000,7);
    const fischer=household('Fischer, Esther');
    bill(fischer,'neileich','Youth program sponsorship',18000,-64);
    const rosen=household('Rosen, Yaakov & Sara');
    bill(rosen,'zechariah','Learning sponsorship',5400,-93);
    const levy=household('Levy, Eli');
    bill(levy,'bais','Aliyah pledge',7200,0);
    add('payment',{householdId:levy,fund:'bais',amount:1800,method:'cash',date:today,reference:'EX-2',allocations:[]});
    for(const [householdId,frequency,offset,amount] of [[green,'monthly',7,12000],[klein,'quarterly',18,36000],[levy,'yearly',28,120000]]) {
        add('schedule',{householdId,fund:'bais',description:'Membership dues',amount,frequency,
            terms:14,occurrences:frequency==='monthly'?12:4,start:day(offset)});
    }
}
