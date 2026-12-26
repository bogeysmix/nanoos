'use strict';
// The CloudFront function in front of each web app: whatever address a visitor used, they end up on the one
// real address. It catches www., and the *.cloudfront.net addresses the apps had before the domain, which older
// links and invitations still point to. The API only answers the real addresses, so without this an old link
// would open an app that cannot load anything.
//
// It runs in CloudFront's own small JavaScript runtime, not in Node: no require, no modules. Neither app uses
// query strings, so they are dropped.
//
// With `app`, any address that is not a file is answered with the app, which does its own routing. The public site
// needs that here because its API is at the same address, and CloudFront's own way of doing it (CustomErrorResponses)
// would turn the API's errors into pages too. Without a `host` nobody is sent anywhere.
const redirectTo = (host, { app = false } = {}) => `function handler(event) {
  var request = event.request;
  if (${host ? `request.headers.host && request.headers.host.value === '${host}'` : 'true'}) {
    ${app ? "if (request.uri.split('/').pop().indexOf('.') < 0) request.uri = '/index.html';" : ''}
    return request;
  }
  return {
    statusCode: 301,
    statusDescription: 'Moved Permanently',
    headers: { location: { value: 'https://${host}' + request.uri } }
  };
}
`;

module.exports = { redirectTo };
