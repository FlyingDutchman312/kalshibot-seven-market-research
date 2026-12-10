'use strict';
// Offline composition only. No listener, scheduler, credential loading or activation.
const {createArchiveUploadGateway}=require('./research-archive-upload-gateway-v254');
const {createGatewayAuthority}=require('./research-archive-gateway-authority-v254');
const {createGatewayStorage}=require('./research-archive-gateway-storage-v254');
function createGatewayWorkflow({client,authenticate,storage,enabled=false}={}){
 if(enabled!==true||typeof authenticate!=='function'||!storage)throw Error('Gateway workflow disabled or incomplete');
 const authority=createGatewayAuthority({client,enabled:true});
 const writer=createGatewayStorage({...storage,enabled:true});
 const gateway=createArchiveUploadGateway({authenticate,authorize:authority.authorize,writer,enabled:true});
 // Expose only the authenticated gateway boundary, not the underlying writer.
 return Object.freeze({handle:(request,connection)=>gateway.handle(request,connection)});
}
module.exports={createGatewayWorkflow};
