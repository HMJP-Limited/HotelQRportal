type Release = { version: string; sha256: string; size: number; expires: number };

// Auto Setup wraps this exact signed release. Never send the interactive
// bootstrap to the update service or associate it with a different payload.
const autoSetups = [
  {
    version: '1.0.0-rc.48.369-legacy',
    payload: 'fd5ddae5d71f14a8235a09c673268a068316adc9b4a88eaf539c61e035539b6a',
    sha256: '04d76654d54743110dccd2576192c55f4ed404e3e9413587589b635e7855ca8a',
    size: 378435600,
  },
  {
    version: '1.0.0-rc.48.368-legacy',
    payload: 'b0fec1b84ea5d41c1c86cc87235aa4d7b00b454fc668f0748a558764f1a04164',
    sha256: 'fecb92311d01d278b21c50d3a232c7abc3a89b1bda67bd58b0cedfdbf2675da6',
    size: 378435080,
  },
  {
    version: '1.0.0-rc.48.367-legacy',
    payload: 'e2d0444e58a5b014c350090d1f089e59d9338e6fd5a0a73d70f2a838fc39cd7c',
    sha256: '8c7d4ca484151897244f5d6fc6c237b126266655f0b3c6f82d28a6817421a1e7',
    size: 378391056,
  },
  {
    version: '1.0.0-rc.48.366-legacy',
    payload: 'ef070942138d33c0f49409443f29d27d68c8c3a1a839bf23b5a491b36a32799d',
    sha256: 'dee7e9f19017ed4d81e0ec4f08212acbc14d619e00ac579ccbc1ba53d6fcde43',
    size: 378391056,
  },
  {
    version: '1.0.0-rc.48.365-legacy',
    payload: '2a14422d5a5eeab24879c6f335ed66cf5e211f546ea4c4812939d56c16e7b0b3',
    sha256: 'd8544f07c114ff3f9bda53b9206c1e5defb31247368cc93cceedd411687a1a25',
    size: 378390544,
  },
  {
    version: '1.0.0-rc.48.364-legacy',
    payload: 'e8ecf6f03a886f30953adf18bfe6dbe999d7412e0c0897258cd8ccd80de90ed5',
    sha256: '347ce94d956178127eeeaf6401ffeff7b9ca6c476bf1db408eed7bcc7a94a987',
    size: 378381840,
  },
  {
    version: '1.0.0-rc.48.354-legacy',
    payload: 'c4e00174b170409e0aa53f72b30c7ed7ab392dcd9700ff9438201c00e2870a44',
    sha256: 'b814a6a018e22d714d020b8bf0a2abaaa4c6ad339ae1da0a687b1fdcc1ad00be',
    size: 378381320,
  },
  {
    version: '1.0.0-rc.48.344-legacy',
    payload: 'a51a2e8911da12995847dc249d306eabce87b0902a554f1b2f9a553a7d545ae1',
    sha256: '6b4fedd4d78aac2ec49432a9a04781e1cf9494b78488a472083ab4ab6a0cac94',
    size: 378376720,
  },
  {
    version: '1.0.0-rc.48.334-legacy',
    payload: 'cb364188ec8958b48f5cdaf64f3420da1e37faaf7ce8b9e2846fc6c3b47ed146',
    sha256: 'abb5275edd6919e5bf8caadcdac57088e06a15f11868dd9dd5e2820de27a24c1',
    size: 378365968,
  },
  {
    version: '1.0.0-rc.48.324-legacy',
    payload: '5cda3370134452212f839c9ad95ef2e865aade16418d5a7fa15996a590339537',
    sha256: 'c413f916ca2de630a4e84c22780223ca2a3795c807478003c7fbe627ef52d822',
    size: 378363400,
  },
  {
    version: '1.0.0-rc.48.314-legacy',
    payload: '8def537d79a4a52218f686ba976d127fe99fbf505fc76782b9dd33fceb5ba59a',
    sha256: 'b36c0f4f7ec08fc857a1f4fcbb7f8102dea14f0296694f0100a7850ac8748a9c',
    size: 378361352,
  },
  {
    version: '1.0.0-rc.48.304-legacy',
    payload: '45c327c971ed1e65f99c84c61a5471052d755685ff34013205b369e037747fea',
    sha256: '1db2f19c82948e4a9790a132f5da063ae4ddeb2afbd6a73ae3e215a20f577d71',
    size: 378357256,
  },
  {
    version: '1.0.0-rc.48.294-legacy',
    payload: '05b36166e4de3e86a482e965b7488a7608dfef20e23ef678263202da931cd48c',
    sha256: '0d598c6abaca71a8bd98e5c6bcac37a4ece9b4033485db62ca967b9f940c3189',
    size: 378356232,
  },
  {
    version: '1.0.0-rc.48.284-legacy',
    payload: '82be833d90e69a7181a0dada3535e9af3978ed36b4f428f5ea910228b65906ca',
    sha256: 'a784c67820f50d984eb0e85636a1add0e90bfffdaff066ed511d08b187a04d61',
    size: 378351632,
  },
  {
    version: '1.0.0-rc.48.274-legacy',
    payload: 'd76c9dd9d447adadb30b8d796e0ae92bdcee9fd19036d88ac8da03234e3ebce7',
    sha256: '3cf2c4649aee44bdc033555328897354d56d0f711c32de45c58bad7e6bd0e307',
    size: 378349584,
  },
  {
    version: '1.0.0-rc.48.264-legacy',
    payload: '941a22cfb7def95a3d56bd4913c3a4659bcb5f952ec17915acbe9edeed04bb3e',
    sha256: '2d68c5c5084216cbc7213c60bf160b7ad78689852ec0a5dc51eef09b7e87eeb3',
    size: 378348560,
  },
  {
    version: '1.0.0-rc.48.263-legacy',
    payload: '5f0e9a3e23d1e2ec4845cbeec57e379f24009f61c4cf6ac0f2f0c9eb05a6e05b',
    sha256: '0003d573866626d2a2503ee7e08c69ee352e68aac0c898e410a9ddb0e1fd3a01',
    size: 378344464,
  },
  {
    version: '1.0.0-rc.48.262-legacy',
    payload: 'c2e35889e82fe1f88ffe6e5b6f3601d9bc9b4c41e3b660aba49ec3a284d5354d',
    sha256: '154b327ba07080090e06bde1383c3fcc3d0709ec56028308ce7277b0aa48d1fa',
    size: 378342920,
  },
  {
    version: '1.0.0-rc.48.261-legacy',
    payload: '09a3d32b14913dbe79fd2ba7ab7e1837af2e6afe72947bbd541766408877f81e',
    sha256: '3d547160d045f96562efe4076c4f31d098ce229497d772725d88967c530e509f',
    size: 378343432,
  },
  {
    version: '1.0.0-rc.48.260-legacy',
    payload: '5899ed33904b7d5da87fcdc7dc54118b37e508d552484da1f9dd7413bae26c2f',
    sha256: 'a0cd36dde3e86c3dbf9d15ae6ebebab738b80e9bac05920c909371f3e30de696',
    size: 378341384,
  },
  {
    version: '1.0.0-rc.48.250-legacy',
    payload: '415eb2f9b687e552e495f802520d5a427e96072966c1d898e954a99df0f121fb',
    sha256: '85fc40bc123dad32b60e0e1fdcd5d7a3afc7b3ecab3776bf0239cf320645ac30',
    size: 378340360,
  },
  {
    version: '1.0.0-rc.48.249-legacy',
    payload: '9e75fcb5d0ac423c6254a39adc2ff418cfefce923ef93a4c9e3d91f3f8e2b40b',
    sha256: '6fa70d84a7416a899b46e157623df36ea61628ef668aa6cf05d2ce7952c3ba38',
    size: 378339848,
  },
  {
    version: '1.0.0-rc.48.248-legacy',
    payload: 'd4a34261e23600bfb5e562f3cb27653f7227af10cb5f24c661c3e8f601ef2bf8',
    sha256: '8c997c028a3c7bf3dc18d876bb98e1dfcfb72b57f7da1824d0eb9312c4c554fe',
    size: 378336784,
  },
  {
    version: '1.0.0-rc.48.247-legacy',
    payload: '284904c6a88eb7e802c539ced96fab3d829fefbd53fd64b7b9fcab62b39027f1',
    sha256: 'd321fc48c117ca5cf546a355e283aa7cb9bc9887001d47a4f0d90bb093f70da2',
    size: 378337296,
  },
  {
    version: '1.0.0-rc.48.237-legacy',
    payload: 'b84e1f4e9e90ac5eac2ffaf0bfd277a9d0b942f9893d5b245b3662dfc31daa57',
    sha256: '6c4469056abed8fda180002e0a47c94fc43493aa5375e0f03eba3d6fb40e47b1',
    size: 378335752,
  },
  {
    version: '1.0.0-rc.48.236-legacy',
    payload: '9e7a62913e7b5cedb6f9d2bad52ff9cbf3b5d16115987134d803d1a63a419f00',
    sha256: '45eb24310de48b67fee8cf68766836629a5c44789b8a679e6546f00492a465e6',
    size: 378335240,
  },
  {
    version: '1.0.0-rc.48.235-legacy',
    payload: '83fe956ee33fa16c7e3a86b338ff8d03f168210954fe4290411230dc46b776b9',
    sha256: '8c92dafac90abee4124e29d5035c8e398fc95dd675825e28f171c24233ba27b7',
    size: 378295816,
  },
  {
    version: '1.0.0-rc.48.225-legacy',
    payload: '47af26cdbed954fef363003a235f868eaca0209c0f149ef9c2519cce23f25156',
    sha256: '7f02bf7ceddc90f174d335c0ee910f9546618091033e6caf7f5efa6183acdc75',
    size: 378295312,
  },
  {
    version: '1.0.0-rc.48.224-legacy',
    payload: 'a3bcbfaad32b5c0f24aa5a7f97e2e51ff07567a48238194676b213d47eaba22d',
    sha256: '54306a90661a891dc8cd9d7f68b19f6f925cce98959eabcc726da65d57a3d7cd',
    size: 378331152,
  },
  {
    version: '1.0.0-rc.48.223-legacy',
    payload: 'a32909eca91e9d531b7217a63351b5b7a7503b4b3864c4a8dcfe9cddf774589e',
    sha256: '5358b03a0ff469ee1026d0d1be747f421d7dd2b9fcd75ec7ee13ccfb62219356',
    size: 378292744,
  },
  {
    version: '1.0.0-rc.48.213-legacy',
    payload: 'becc6aa9fff6bb9712741630b5cc703fb8f96bad12c2314af8bdad358a9e8e61',
    sha256: '8e216bf8c3a8f60e0f157784dc185c3b0c32a98cf7d2746553de13e16d752abe',
    size: 378327056,
  },
  {
    version: '1.0.0-rc.48.212-legacy',
    payload: '35ff439c660ae1849f24f38827191c18b23154ce6623e05583a1ba46817ebb72',
    sha256: '7dd318527835145ac586c8dfe6259fd32b3889fc2e6e6434e5005efe82fe0c42',
    size: 378355208,
  },
  {
    version: '1.0.0-rc.48.202-legacy',
    payload: 'dd226c24c7b9decf9d7224432a6986877b8460a12534e0e246b1e7daf363917a',
    sha256: 'a1783f8dcb0392ba1783e44e2067923de58bd81ff128b212d4bec9863a1dfdac',
    size: 378354184,
  },
  {
    version: '1.0.0-rc.48.192-legacy',
    payload: 'e9692687ac082cfbf28167c26a21b0316e2b3a43c44b758137c4c26c4bfafe79',
    sha256: 'afda41cb5b5f95c08a09f8890ff70a3a821d644b1486c005762bbf3e47220f50',
    size: 378349576,
  },
  {
    version: '1.0.0-rc.48.182-legacy',
    payload: '0e93f3255787f780fe45d5fc71942ebece34d7275484f6d10b4099f7b58410af',
    sha256: '842463904dd378fc7bccf63eb3afe61ff4e10cb2fe0dadcd4d4aa59e67f0565a',
    size: 378350088,
  },
  {
    version: '1.0.0-rc.48.172-legacy',
    payload: 'a806a65f348adeaeffa79f2d62c812e85e7c7ed3bf85bc33f1d2859e0ab8ad3a',
    sha256: '211c6e497c9d8e95b06f78db5542b28625e5db8550bb24d6732dedd0d960167f',
    size: 378307592,
  },
  {
    version: '1.0.0-rc.48.162-legacy',
    payload: '77f4a19574f343cfaad19e28c9b25021e1ef944ab0c0a046ce7712f1dfb676d2',
    sha256: '625947bc979360b70ba0a5eba50e7211d3e36d734ce0720ee59acd37efe433c3',
    size: 378305040,
  },
  {
    version: '1.0.0-rc.48.152-legacy',
    payload: '5f27e27290e3451e1db94e7d4277af1c9a43a43fc50ab71e6c4c9673623767b9',
    sha256: '82e47fcac4c94476f4dd12ed335be81b472dd4bfbde82c7e1650a59df6b1ee2a',
    size: 378303496,
  },
  {
    version: '1.0.0-rc.48.151-legacy',
    payload: '689c172986a517a256e4309c312427989350fbeab3aa78f05f862aadcce1fe05',
    sha256: '9c832c6e79fb2f975ad3726fb79beacdc67deadbaf9ff17a76edb92c32ff9f9b',
    size: 378305032,
  },
  {
    version: '1.0.0-rc.48.150-legacy',
    payload: '28b07c8eecc4a0508c066fa95e200ca04b52ff65a44f659ef55c92760982c63f',
    sha256: 'ef7ae2321b179fd8df383f635eaaae9a7cdfb44eb220182d260fa02d6a5e1122',
    size: 378305544,
  },
  {
    version: '1.0.0-rc.48.149-legacy',
    payload: '93157071eb722e7ff369cea31015e5f9a12e2ceb6635521505c9bab0db6f78e4',
    sha256: 'e8b20e5f2575f8e820e222349df4a54b3882a1f3803275b0a41062003d62d3d5',
    size: 378304008,
  },
  {
    version: '1.0.0-rc.48.148-legacy',
    payload: '9bd7ffa2e821d442e7aaa57ff995e75756da50b50c37b10f153f0ad5edb761a7',
    sha256: '3e6f8cfdcd709721b60db67bc16afe2262fe6efd70b9af1053e76c0ba09900bb',
    size: 378304008,
  },
  {
    version: '1.0.0-rc.48.147-legacy',
    payload: '220a0b04d9cd6b3084c6d0a7edb343c63ca93f72146f17801cac0bc1ac0c19e3',
    sha256: 'e73eaeb8e5c7b7752e61773522da0b4daeeaa7668f541ad2988e9f5624e4c396',
    size: 378264080,
  },
  {
    version: '1.0.0-rc.48.146-legacy',
    payload: 'f0bee573170eb85898fddeeba3e9ba262607b80b98d2dfa183be380e9b5aada6',
    sha256: '58eecb3cae66e7e534cb395f1ead7806f88826a3a37be283672214dd36ac1d1b',
    size: 378264592,
  },
  {
    version: '1.0.0-rc.48.145-legacy',
    payload: '77db324cb3c5c2ecea8a99de3f92390a72ac917d08503e1f404b01bd1a304bd9',
    sha256: '81cde500df6ff42235a2b61b6b6ce751e96055dce9891bd03f1206ee9abdd611',
    size: 378264080,
  },
  {
    version: '1.0.0-rc.48.144-legacy',
    payload: '0c7f83fdf2b44294a20fb2d8f7d49c4e407892dc5b3450ebc68b4339088b969a',
    sha256: '6cea0721cc01793dd9eb1b586246a1d4ffcb9d40ec164446d30e44ca84a57c4b',
    size: 378264072,
  },
  {
    version: '1.0.0-rc.48.143-legacy',
    payload: 'bcd2f673c86d4c680b3aa97d18bb9fb12f67bcddef6fe9b6e3c5e223c837087f',
    sha256: 'abd024405cd43248bc90cf48804be7372512df00b499184ae2dafa73ed6b51ae',
    size: 378264072,
  },
  {
    version: '1.0.0-rc.48.142-legacy',
    payload: '0b725df1b178cbe702dd1cf581c8d2f0681ba8ed854e9fe35dd0b4e5736d499e',
    sha256: '0cd90f2a5eef1f8678a70bb8817e82481b15d2a5a791e1625d87caa5600d6f80',
    size: 378264080,
  },
  {
    version: '1.0.0-rc.48.141-legacy',
    payload: '38f5470ca18271cdb5bc56bc3c08e3b306c64f393094b4ee3ca8cc4f6836856a',
    sha256: '3b410e3340945cdefbc99bccf3fe1bb3b68ca5e9c918f7d7473d535958bc40c2',
    size: 378264072,
  },
  {
    version: '1.0.0-rc.48.140-legacy',
    payload: 'c5b1aba148c8109f626720b22c5a8a0400526a28357d0b78d53258231e477f1b',
    sha256: '17dee6f7d475afb8f6f3514c6785c650b45ab203184248b87393b19ab5e4708d',
    size: 378263560,
  },
  {
    version: '1.0.0-rc.48.139-legacy',
    payload: '4392c6d660639dbff22dedeb146fc938d87f4e640c845bc507169e695fca90b7',
    sha256: '4b89268ee8b9f2c80ae6643786d687d8a43d54cd333dc50ca0bbccc05901b63d',
    size: 378264080,
  },
  {
    version: '1.0.0-rc.48.138-legacy',
    payload: 'a4cf2c00b74b6adc273ecae1b76db1891d49616e381ed5acbb1766e65f58d0c4',
    sha256: 'e218723c55334baddd4e4ece6bbd464f3f84c682f7e832718384ace97836b400',
    size: 378264072,
  },
  {
    version: '1.0.0-rc.48.137-legacy',
    payload: '3348bdb0e2d95486726646137af0023f46660720c09b2e8d1fddbc6f2ec05f1c',
    sha256: '34993be175d23db21fee955267cf5c4176dc96d7eea40c6afc89f26e535f72b7',
    size: 378264080,
  },
  {
    version: '1.0.0-rc.48.136-legacy',
    payload: 'fb01e2043435d31400279daaf5f49c01ce1261434e3faf6ac932bfe4104d7aab',
    sha256: '15a588fe78f4a123c926b44bbaaa08c9d567375247945bfe93c9d0b951f544d6',
    size: 378264080,
  },
  {
    version: '1.0.0-rc.48.135-legacy',
    payload: '1ce7ff40d9b956df8bd9eb665f12ab04c71883431404e451ffc0550f86b93232',
    sha256: '2a59a955bf4bd69c2884374bf0e7d970ab766ba845a8b64e81b137caa483a2a6',
    size: 378264080,
  },
  {
    version: '1.0.0-rc.48.134-legacy',
    payload: '89f24eb67a5142dcd10a86bdab05bab38de76643c655adbbe424625caafc022b',
    sha256: 'f465ee0f50475b3338bafa0d23c2c72f14f5ef9d5fb4ed298fb2ce8229e3ab4c',
    size: 378263568,
  },
  {
    version: '1.0.0-rc.48.133-legacy',
    payload: '539aad30eda098bed12cfd0404618b347e313c9ecaff66d8185c3416f2faf7c4',
    sha256: 'd83e2b5e8ba67dd68fdbe9e9e4d131c460f571c087ffc49f0c7c942b733c737e',
    size: 378261512,
  },
  {
    version: '1.0.0-rc.48.132-legacy',
    payload: 'a4059fe6341566f02a5c0b329f16976ccfe3acf121b499300e3e52a3d1271fb4',
    sha256: '483d5878fb497f24c0f571a8edd710a112e6cf2fdf11b274d336da370c46b3dc',
    size: 378258960,
  },
  {
    version: '1.0.0-rc.48.131-legacy',
    payload: '5e9cd5f4acce972281c8511ac1a339ed3770006bb17f5a1ce6101784fbd57cbd',
    sha256: 'a88edf137977fecc5514f8930bae8541c6b4f63a9427159cbe7ca06b1461a2bf',
    size: 378254352,
  },
  {
    version: '1.0.0-rc.48.130-legacy',
    payload: 'e25f79d846ef191fc465e23622e2cad1404e9673c667344dd529a8176c2353c4',
    sha256: '12ba6683826f5f614c170662146bd6c18b1b0f96244ef66cc91fc8372b592f9a',
    size: 378253840,
  },
  {
    version: '1.0.0-rc.48.129-legacy',
    payload: '9859992aab8d4d9e90f85cc5cdc718ab83fb20e755a7e6d30834997a87af1c64',
    sha256: 'c6b695777de5efd7af121349f67d3425455bd7e5adee8250b5472100980fa57c',
    size: 378252808,
  },
  {
    version: '1.0.0-rc.48.128-legacy',
    payload: '7d95d4a67491063055e341558560f47be98cba9a8881e44a53d2f6fa96963aa4',
    sha256: 'bf35886e8feae8b5a5d5669d2b71694a7c7a769aa5bc68c75d806910cb3d4383',
    size: 378247176,
  },
  {
    version: '1.0.0-rc.48.127-legacy',
    payload: 'b612ce485fd8613facbc733e2f196fc6ca2fb4eabd01779199a3ce59d75240cc',
    sha256: '7aaa3c6643310a16ec1a11aef6b8782191244a51eee0e222b29c6fa1b2dd0fdd',
    size: 378245648,
  },
  {
    version: '1.0.0-rc.48.126-legacy',
    payload: '2a04423c02cd6810c7589b53e3978fc111cfca544de3e3afc0fdac390534c931',
    sha256: '84d4990331654fc65b06d3dd959a486efc5fbe02638208ad6c92ccca71dfddc7',
    size: 378243600,
  },
  {
    version: '1.0.0-rc.48.125-legacy',
    payload: '15026bac85bf47f1994d8b2cc73d6a352037d3dd376e17de5c71eed17e750ec8',
    sha256: '6a156bae4755dec96f9b3ed60a5e0eb3f71e9a0985734855d4823f3a6817962c',
    size: 378241040,
  },
  {
    version: '1.0.0-rc.48.124-legacy',
    payload: 'daba2c02b79b25bea170fbf9c3ddc8fd2f78baf39e6ac929ddfb0cb1c26f2a93',
    sha256: '804afce831f9aa6fb4226538e45fe242b265d4db07643e5ea4db70d52779da33',
    size: 378222608,
  },
  {
    version: '1.0.0-rc.48.123-legacy',
    payload: '5e81929f2318b0033a0a0864cdb9149654df744b1d9292abe49ab9cbe4568a84',
    sha256: '567a0ec8a1783bee75eaafc76542f1d0c4947778681bc240a64437d3ab6edd8f',
    size: 378216968,
  },
  {
    version: '1.0.0-rc.48.122-legacy',
    payload: '816299357b8e1423b1ba977c8f8a5ab894195aa0d2f8f55875bf79a56cfad630',
    sha256: '17d71c66a53a71b678c51f710f0aa3d6c7b8b33a3539ea5fc69a78a14855263f',
    size: 378214928,
  },
  {
    version: '1.0.0-rc.48.121-legacy',
    payload: '0c08193de60f4048fc07dc8c1c2cdb450d8f950c6ad59b269853bf350f61d9da',
    sha256: '0a99b06a071b44f61fca207e24f2362f049c677ca5ac9633763e65c6c19e94f4',
    size: 378211856,
  },
  {
    version: '1.0.0-rc.48.120-legacy',
    payload: '6fac48021c3e61aa7da259dd0303d9f2ca2bf36535d1bf903705d135ffcb28c5',
    sha256: '72b7c595e991b3783649825c20d46900e9a4ebe2b1a335fb28f5d670bb693740',
    size: 378211848,
  },
  {
    version: '1.0.0-rc.48.119-legacy',
    payload: '44dfbe29951ab8f5477285c2cf9ebfa6c33eb6c200fd72640822d66e98b811c3',
    sha256: 'd0065cc91a92f3f63bb05211e5522d5a737438af6c10a924ed4544c25adc0b81',
    size: 378209288,
  },
  {
    version: '1.0.0-rc.48.118-legacy',
    payload: '60cfb9b90a14c928bf59ba5e923ed4b72ceb9a03f5ff92c40f46e7bc55785e0b',
    sha256: '20d3518925bbc313b70b73a920ff691ae1005cb0620dcd4bd8d92caf108cbce9',
    size: 378209808,
  },
  {
    version: '1.0.0-rc.48.117-legacy',
    payload: 'a02d79a30c17afaf47c017c4eb2fefc531edf6e4344f03b96fe02e59de7c7738',
    sha256: '6c06559283ee6df7236e851f380dfbb8bb4ef82126b61764950ff9a321e9417c',
    size: 378209296,
  },
  {
    version: '1.0.0-rc.48.116-legacy',
    payload: '094e8cb9f88e3b4d8ee7c51bbe2fc4d77640f139d0da9f30a6009273c56465d3',
    sha256: '50c1cf5fb75ace7252597db4d84a3910975ed9329f09c66a35aa6f6070429b64',
    size: 378209288,
  },
  {
    version: '1.0.0-rc.48.115-legacy',
    payload: '65522f6f96bd7e7750e19a63c8918a0648d988ec71b86911b769cf0e1c1321b5',
    sha256: 'c4b3f250215c02ffa7706485eaa8d2a202b4b841b6362ffa4d9c175cefcc6203',
    size: 378207760,
  },
  {
    version: '1.0.0-rc.48.114-legacy',
    payload: '5e6a295eebeac2925df10fe3ceff506a5d15722e768cf4254859f7a2339b25c6',
    sha256: '2ff64d15aa60c7830aeff530970bd800f6a0d16fa5b037be53f1e394b186c369',
    size: 378197520,
  },
  {
    version: '1.0.0-rc.48.113-legacy',
    payload: '9d89f026b975316eb061001e072f4f262eba366162fdf1db9de110dc41d4dcbd',
    sha256: '96fe5bab8ab7661b1c40f7a66cfc9aa958ee6afbee90e52f55efbb5a1602ac38',
    size: 378197000,
  },
  {
    version: '1.0.0-rc.48.112-legacy',
    payload: 'a1186ffbdab2e5140d9c5b303a00a2bee444df8efb78444a3c7cdc9037ee0d0e',
    sha256: '4534303241e2beacc20edcebd4ec67af81663c9ccaa9776f216067b09d65e6af',
    size: 378194952,
  },
  {
    version: '1.0.0-rc.48.111-legacy',
    payload: '7944b2e660a010656c4f5219dbdebd0a590ca06ef91bb3b8316d159eaec2ce3d',
    sha256: '184dd847e46044dc1dbbafbc11786ad472b726e7e1b2253ec98af0ecfdfe23cc',
    size: 378191368,
  },
  {
    version: '1.0.0-rc.48.105-legacy',
    payload: '4a978f0afb309972b5e32f7d1056244c664f14059ba66b17b5cf7ea1f019591a',
    sha256: '8e56d71eb20235a46c19b0837ea2f8f76feccd5e4eca4926e59f677b09aca69a',
    size: 378187280,
  },
  {
    version: '1.0.0-rc.48.99-legacy',
    payload: 'bc144b787fe3ed87611b4a6fa0dae489b5306b4081dd7e9f526c0f7ea319b1ec',
    sha256: '6e92ed4b989923cad4722786dd347bec9b8055230506d1f3039222d5358c03aa',
    size: 378186256,
  },
  {
    version: '1.0.0-rc.48.95-legacy',
    payload: 'dfbab0afd90966c4c2cbb931983c520e01b0f5c79c9e4ff808f28d021cf03ab7',
    sha256: 'ae4d85ca6427d2d8e1882690370cdc102c7bcea03c83b5de293339560123fa85',
    size: 378184712,
  },
  {
    version: '1.0.0-rc.48.94-legacy',
    payload: '903a408d5ce926c4ca8c26b01d1301f9caf07849789d7c64ee4388ee6ec740ff',
    sha256: '7484ef1f3f5543737b36d68873cb0095b73b48285f85c46608bbdb0c1c5a1df8',
    size: 378184712,
  },
  {
    version: '1.0.0-rc.48.93-legacy',
    payload: '81f155e1a5cf8f304616e04d8914289699cf5c6afd0a5909cd9e5499bfb4b28e',
    sha256: '5e717f8e38c6d6f624621a9bccc72d74b26007242ae7bb6a2c0a1e0925c7c94c',
    size: 378184208,
  },
  {
    version: '1.0.0-rc.48.92-legacy',
    payload: '38c74abbfb9fa7e2b96269c9889967475bbff64190f2c0969072939e2a9a4144',
    sha256: '9d5e9305add5854f017004a59a43bafed504b3aa10a59bd7e98fefb4d66918cd',
    size: 378184200,
  },
  {
    version: '1.0.0-rc.48.91-legacy',
    payload: '46eed4c0ccda2aab0a8928b9b296b2d2d663f2351002cfa01e712a03a875529a',
    sha256: 'a564336502e26f4fc457ba423b8d6a1d0b7d8d8f27aec299b60bea6eb42de688',
    size: 378184208,
  },
  {
    version: '1.0.0-rc.48.86-legacy',
    payload: '6f3176a9be1ebf11954542bbedb8e5bc6955d69fe6649f12ee70a318f6bec1ae',
    sha256: 'ef2118213e03c4ed6c4e02b060a40e65bf4bf8ac984f957d9e788b4d61dab3f4',
    size: 378178064,
  },
  {
    version: '1.0.0-rc.48.85-legacy',
    payload: '7f36c7fceae2da9ce39e5d640d3f13ab067c10ba0e160834581443aec93693fd',
    sha256: 'b395c1ce1f5e73618fbc75bfd256fe0b135dfcd8f40740777e11c029297ee6b9',
    size: 378173968,
  },
  {
    version: '1.0.0-rc.48.84-legacy',
    payload: '50aac14032e74ee8b3d8bda89f0d62f692539940f0127985b176cd6e5727055b',
    sha256: 'b1c314af571dd9cd74c05b3b36a898dbbd9f1f8be180566be5051287fdf3958b',
    size: 378166800,
  },
  {
    version: '1.0.0-rc.48.83-legacy',
    payload: '70c74532f1a452569380f3beff20f45d2016e424731581f73d5cd929eae2dc28',
    sha256: 'dabbc408280f337226e82f9d5a75cc7722c7e50d5a6302708bcfc76bc1cdef67',
    size: 378161168,
  },
  {
    version: '1.0.0-rc.48.82-legacy',
    payload: '252c8c99337eeec79654e5ad49132bfb8e95605fc6653d7e39d2e3a1614c9fc8',
    sha256: 'b8b4468479601d10e3d0a6c3dfc95f007be061a93a2fda9fd07a5287146df260',
    size: 378468360,
  },
  {
    version: '1.0.0-rc.48.81-legacy',
    payload: '72a5adc2d972db3d56742a67e2d95a214691c86b9420979ce4e3bf098e5bae02',
    sha256: 'b8074c1e5a692998fa418687bbff23299a63b188972d55be46bc4e819cb3ea7c',
    size: 378302472,
  },
  {
    version: '1.0.0-rc.48.80-legacy',
    payload: '881cbe26dc45d42558ee835c2f773ba915000dae78846412a18e2592af8eaac8',
    sha256: '575f42646db11b3056f6be0b882eb55f72184270e8ca117285d49ade075e8e3c',
    size: 378268168,
  },
  {
    version: '1.0.0-rc.48.79-legacy',
    payload: '711787d04beebd2adeef69cef6089c777a53fd8a652caf7c6b136ee4064ba5f7',
    sha256: '517874db57a84180a3779fd80b2d4da71302fdcff8c300dd7a4645e3f6bc8acf',
    size: 378266632,
  },
  {
    version: '1.0.0-rc.48.78-legacy',
    payload: '1f67f1fba6f31bb13a18a8881fd96fb7357188d45e281eb8c07a8d531e291bca',
    sha256: '3e91897368cb1c65fb47d0b3ab68edf8d5c1793cc59275e30327adc7f171531f',
    size: 378265104,
  },
  {
    version: '1.0.0-rc.48.77-legacy',
    payload: 'd2978811b02af301971d04c5fde2b995c8239a518cd9b7f3370b46af7d9fe190',
    sha256: '03654b450ec90da1f6376693bcbaf81795f2564595d7621276e070859ba39ae3',
    size: 378260488,
  },
  {
    version: '1.0.0-rc.48.76-legacy',
    payload: '0c135105948dee02e4a4497ef1f505d752498774a0927a608367834c39588fa6',
    sha256: '0ae54e8f3bfe3693f776f34f77a88e1b2139151ab1ed1b2cd192eefc55789219',
    size: 378253840,
  },
  {
    version: '1.0.0-rc.48.75-legacy',
    payload: 'b91c88bce7761cc73663aabca10ba42400affd34aa4c851f36fafa28accc8969',
    sha256: 'fb3b5ca3b13b2e5b5e3fa82fb4da8e8b53d1584193e2d480ec5cc75acdda0d35',
    size: 378238472,
  },
  {
    version: '1.0.0-rc.48.74-legacy',
    payload: 'f0cea9935f9863180c0a7290358e49d24c092d691688fc042148fe15bff8736b',
    sha256: '15e414973ba1dda7aef3869d2e65f5d37c36003a5f50e99cb5d27935e151de44',
    size: 378238472,
  },
  {
    version: '1.0.0-rc.48.73-legacy',
    payload: 'a234a8e83192b4393523e88c74ac5b3e1c42e77109f3dc9f62cb5fe805170304',
    sha256: '7e681834f95684ffdfaa0edbacda01910daca03a22fbcb0af40b84f6db6eb397',
    size: 378236424,
  },
  {
    version: '1.0.0-rc.48.72-legacy',
    payload: 'ca54e6b15dce774dcbf6287e824b4179c0e1c3451a8e9a0288b37b9b8e295432',
    sha256: '89071bb45d5c18ab2f2af4a463ff1c02d0c97f9b949998d1b0495d1c041d3c4d',
    size: 378229776,
  },
  {
    version: '1.0.0-rc.48.71-legacy',
    payload: '269d194f21405c20571cca2baf3c28f63343e05e2813170dc74c07516f22d5f0',
    sha256: '3d07a5a394bd7d8f75c45c3ae037ee27dd14a7e4bec948e9c3b8e995d6ca307f',
    size: 378221584,
  },
  {
    version: '1.0.0-rc.48.70-legacy',
    payload: '092a1c9cbcc6d4de9a3196fede6d19f6f49cc6e2746e3cde16d7df94c79edc0d',
    sha256: '75f6728a33459c204995365d9d3dc45321c83fec63239b193b750bb5f414060c',
    size: 378221064,
  },
  {
    version: '1.0.0-rc.48.69-legacy',
    payload: '65a66fbf459dc1de6a8df56596e604606b0583efe334ad84ffde99eb0184cebe',
    sha256: '1ef11961112fb2ed8310723d6b88a37a28a6a7e9ba0532f734e4dc2f6aff7a49',
    size: 378212872,
  },
  {
    version: '1.0.0-rc.48.68-legacy',
    payload: '7b58097b855307b7508ba1063fd24df18d2c20b6bd17f9268331c6fc4621aff4',
    sha256: 'a33b706e39cd8a2d9889325be432ff25b7d5d334febf00762f2940d1ebb53a31',
    size: 378150920,
  },
  {
    version: '1.0.0-rc.48.66-legacy',
    payload: '36fa84941ac07c48439d3329ee09e9475d2370f736a71c839f1d1b973cfa6ed9',
    sha256: '3baa6ea5718dbedbf5ea8323a8a3adb9b1c5adbfab49a7b74f632b7eabd5dc34',
    size: 378141200,
  },
  {
    version: '1.0.0-rc.48.57-legacy',
    payload: '7778459be144881b8db4246928d14bf39e79fd9dc7d972099a7a5ac1ef8594a6',
    sha256: '6fd7fb8f6014059b73316a7317d19e59bb7e887ad320abb2dcff831d706e0a35',
    size: 378136080,
  },
  {
    version: '1.0.0-rc.48.56-legacy',
    payload: 'aefb244b2a19bace86cd8566e1d9d3595c5fc18dcddfb27378c138d2d2df789b',
    sha256: 'bd95781e699d945e3e1b9fd90304062f0e65e8074d8bde7fba24c71cae05208e',
    size: 378131976,
  },
  {
    version: '1.0.0-rc.48.55-legacy',
    payload: '971a1828c33ea7d4b0eeb8e35a1891ea11c977a746f96883e6b7a44a28a696dd',
    sha256: '931544335544c7109cb2a3f2b4c15a20d56867d88459842b1eaea66db48de124',
    size: 378126864,
  },
  {
    version: '1.0.0-rc.48.37-legacy',
    payload: '4c8f080c40e256871149b52172bf2fa0b920e01ef7feaffd3297b668e8b45f09',
    sha256: 'f17eda360b9c0e22cfde05f098073b84a749aae3eff793704c05a083f1a53d7d',
    size: 378126344,
  },
  {
    version: '1.0.0-rc.48.36-legacy',
    payload: 'e1291e68173076207cb00f22f2908a536439545f2d22163e3e5aea3a2c3a1bb4',
    sha256: '7e53a0d8219d6ecf677e419464d7c56beee3550bf85d5487272a81537ed6c343',
    size: 378120208,
  },
  {
    version: '1.0.0-rc.48.35-legacy',
    payload: '4771d8fe5e917a30e03dbd7e5cb288bd15d9452e6ca796e23d5e44dd58373622',
    sha256: '8970bfe1f9461e82a9505f21ed63f8280897ff124d3f92f5e16c0aa5316a2b21',
    size: 378101264,
  },
  {
    version: '1.0.0-rc.48.34-legacy',
    payload: 'a0d61820fbad5a9e15f4496df96ecacae379eddc16b8fb01619f8e70e20b1c2b',
    sha256: 'ad061bd07a12a717e1ee2972b960a9047548e45568d9b2d2cf9e91383e4cefa6',
    size: 378097168,
  },
  {
    version: '1.0.0-rc.48.33-legacy',
    payload: 'a5a79645b30e7dd13cd3cf7a942f41756d8d6b95ce307d9810c67cf99d06b1a1',
    sha256: 'e50376bb60178d1fc6aeaa8a443146400080f76902c37948c778c9bff260d176',
    size: 378093072,
  },
  {
    version: '1.0.0-rc.48.32-legacy',
    payload: 'aa0ef2eba6bfa0f7fd61f365b6cdfd96509e500d3fdc3e520ac4c9b2bc761515',
    sha256: '6da5a8316286d38367be8ebd2dbe64ed21abed664388c3b7cb8528c3d8ee2372',
    size: 378091536,
  },
  {
    version: '1.0.0-rc.48.31-legacy',
    payload: '51d3f00f87c1bbc910c42f15d5ae5df74bab8eba475f3b627a73621f5dfb710f',
    sha256: '167118778270316de81269c23030f630e9a65442402a09d71cedc4a2df05520d',
    size: 378090512,
  },
  {
    version: '1.0.0-rc.48.30-legacy',
    payload: '0d42e133898c9b8393dd06688b67e3e36792dafae326d19047a4e89f26a62c57',
    sha256: '2420215d9d90a7ebd8266e34082c5cfa160c4ea4709bd12c1dc08122450d47a3',
    size: 378087440,
  },
  {
    version: '1.0.0-rc.48.29-legacy',
    payload: '1299297b844b7c00708873d57410728a06b32923c9860a39be7c81dbce00641a',
    sha256: 'c14416fbed9150a025600f8b8b4f7685bad175ced6748bff0e0d8e23fcb4661f',
    size: 378084360,
  },
  {
    version: '1.0.0-rc.48.28-legacy',
    payload: 'b65c8e4f246c672b620c6a2e2d0fc0c2ea5236ca9100c787cde1c7c02067ee6a',
    sha256: 'c507b0c3932ae1861c5f94abac189fc05dacdcf793fbe4e2562d419d2bc7e29e',
    size: 378081808,
  },
  {
    version: '1.0.0-rc.48.27-legacy',
    payload: 'fcc1fd16950b38f4e955df106bfaf2a32020b61cf4ee3daf7eaf2074efab16d8',
    sha256: 'b2aeab628e2661ca9d221498370d4df469ecc6909c2cfb1d367d32fb2e686976',
    size: 378077712,
  },
  {
    version: '1.0.0-rc.48.26-legacy',
    payload: 'a986271213fd66b64992884b551d440536d072850eac04498dd2f082827eed21',
    sha256: '0770eefe7eb8477c3df9a8a9fad12c935d1503e5059275a0cce6a49460a6b55d',
    size: 378072584,
  },
  {
    version: '1.0.0-rc.48.25-legacy',
    payload: '9ca645351286b04cd19e21201f976dfe7cbd5c601e26ce60c582633327d3c9f0',
    sha256: '7f4479ee148a1f91efa80fa206d96e200ef4a45320a82668b045589a2109d131',
    size: 378071560,
  },
  {
    version: '1.0.0-rc.48.24-legacy',
    payload: 'b2f9a6b85bcd0cdbac27b2cb958d55caa9b3b29903c7566a819ad1e51cd27720',
    sha256: '63ea2982a74297ee91c6d1bc848d842931593cddd5e803903ad8dddebc54c6d1',
    size: 378069000,
  },
  {
    version: '1.0.0-rc.48.23-legacy',
    payload: 'b27d7cf6b8bc1179e1faa5d84ecfc0c09afe3bbdf72259c624cef15f00c92445',
    sha256: '774c493e9142d42ef9ae40b389cbc1e23c13f58aeea904bda47d9687e1bb9376',
    size: 378054152,
  },
  {
    version: '1.0.0-rc.48.22-legacy',
    payload: 'b40f56ef7f7e4efa369d28bc3334948a4ec5a830d190725a14c16b7080282de4',
    sha256: '6f434a1d3e0be5c4f036c83aab57d47bf34178bf45c477fb79b663f9039b3a7d',
    size: 378037264,
  },
  {
    version: '1.0.0-rc.48.21-legacy',
    payload: 'ba4a3ed8eb57ab6868e28579646a8ebd04ed48d109f70f879c24ff29b324c31c',
    sha256: '685592eb24e733f486af389264ab58c02dd4b0cd038699ed5db37a13aa5cd245',
    size: 378027016,
  },
  {
    version: '1.0.0-rc.48.20-legacy',
    payload: 'ef7c88b1aee723aba0831691b55f9450da47fec493585e60fdcd84f97501f5c0',
    sha256: '614f8ad7cbced30af7b8aaef5d10a90821829046356f9d93073946a0af4df2fd',
    size: 378026504,
  },
  {
    version: '1.0.0-rc.48.19-legacy',
    payload: '755648c34dcf38687cd430347bcbeb6d6bb1f8a926acb810c1e39de886cfee4d',
    sha256: 'b513f0a26c3f8c6a1c4c2064a40da9610457ed2f6067ddf99a8ce563e6382485',
    size: 378024464,
  },
  {
    version: '1.0.0-rc.48.18-legacy',
    payload: '3fda26a4ecbc125b24233e0e9fa9f303107f38c594a5d3a9032e21e43d372d6d',
    sha256: '6144203600adfe9cbf22568bf965a4179c29c50bb37246532d8b36d465365883',
    size: 378022416,
  },
  {
    version: '1.0.0-rc.48.17-legacy',
    payload: '97515159ddad7c6f56e952f0d022da5a8bb2520b031240df2a64384630f1dec8',
    sha256: '3d34ab5f7c1554e023fcbee7706c2f0c8b2b6440269fd6728aceb674ecd16d7f',
    size: 378021384,
  },
  {
    version: '1.0.0-rc.48.16-legacy',
    payload: '5f3c044644e8e8974a26c69ce46bcaaada00ca24e0dabbd55b89b560ff9f70c4',
    sha256: '746994e04855fb6d73968adf3e7b02552e66f8eeca6c89cabc5200798526c09c',
    size: 377204240,
  },
  {
    version: '1.0.0-rc.48.15-legacy',
    payload: '0982bb9f315b171acb4767e19d8b670c20ebc4f33f0208508604de4be3dcd614',
    sha256: '5f318ce83477cae2b02c3e5ef07e4d764298ab3e073333de38f632c828171617',
    size: 377200656,
  },
  {
    version: '1.0.0-rc.48.14-legacy',
    payload: 'ba93548ff82a8220f0832cce68edff747274cb01eb257cb3e562c370bd6df365',
    sha256: '9251fb5aac6ed7ac800b2b1ebe42de8abd4c052726e9bd72667c9bb6483fae5b',
    size: 377201168,
  },
  {
    version: '1.0.0-rc.48.13-legacy',
    payload: 'cad3d73941d5e87472906e46c3444f834bfc774d915ad897fa40165c9e11204f',
    sha256: '426dfeb6d23076dd6dbab4cc35cf49ea6c0413395b8b3371abd02612e0c5442d',
    size: 377198600,
  },
  {
    version: '1.0.0-rc.48.12-legacy',
    payload: '8da36b8c091d4e88f42585491f04cdbac3d8d3c47b74d6f307ca8e65b6698974',
    sha256: '7ec38ae3e8262e61648fd9fe002421a2f4cd1a7483fe099413cf2728aa473297',
    size: 377196048,
  },
  {
    version: '1.0.0-rc.48.11-legacy',
    payload: '2ca616511fe2f5fb95f146cf8a42eea62cb628da88f29beaef39852dd65fedc6',
    sha256: '3854ae10d8837969d344c4109b198a89f8840a4efc0f80310310795764bcbeb0',
    size: 377183240,
  },
  {
    version: '1.0.0-rc.48.10-legacy',
    payload: '5f16f4a4ea3f4cb4eaddfb5e03492243412c05b166b948dd420949b6ce8c4ea6',
    sha256: 'fa0958ed885aa97176195a5a9dd44eb8b27ff7053b0854b0c1666b58a5f97877',
    size: 377180176,
  },
  {
    version: '1.0.0-rc.48.9-legacy',
    payload: '731277dce5357fbc2ec23042d55cef737889edbedf0d957d06f511ac63e413da',
    sha256: 'a014c34ee7c67791861a8bdd4885f9e8b24586719e90017c4d0b4d585edbe3e0',
    size: 377147408,
  },
  {
    version: '1.0.0-rc.48.8-legacy',
    payload: 'd88db13eef0555534f86ae285541311b4399cf4deb9164e400574aaf4123402c',
    sha256: '4c503967e202aaa6a14d67494b00714b68e86025b288be8f6829d38d6c8ffecd',
    size: 377146888,
  },
  {
    version: '1.0.0-rc.48.7-legacy',
    payload: '84bbddda8ef4900ea469a28aacec1be4f212bd2c2056fc7405c055e5c1cb8b6c',
    sha256: '4a32c8853dcc7305f3c662d75bfece8918db3ec0e1509a2ed460cb6e1b4728cc',
    size: 377145360,
  },
  {
    version: '1.0.0-rc.48.6-legacy',
    payload: 'df00a2bc341ee69ca9df70f0f669f5d307279a209bace8cf01f5d1af36019499',
    sha256: 'b2a2704ab6eaa5c99f58ce0811e609d37d7637c8affafc624f87ff7286dd15ab',
    size: 377144336,
  },
  {
    version: '1.0.0-rc.48.5-legacy',
    payload: '82326692ee0115e8c27fc7c3433eeab548f6dc872b6fe59ba507d494fe0ba171',
    sha256: '42d6dff50994c7b8c1aecb118c1894e3e19bd64f10688c10f12409473ec40f90',
    size: 377137168,
  },
  {
    version: '1.0.0-rc.48.4-legacy',
    payload: '98ca94edcbe2fc55b3eca5dba9fd8b2dbe8cd79ab7e35ab5b62e110bcd7bd473',
    sha256: 'f958189c6241ee16ce437dc05edfb99c3cd9d8b3b77bbaf376607ad06435c2d8',
    size: 377128464,
  },
  {
    version: '1.0.0-rc.48.3-legacy',
    payload: '34723c78fbbb74a4b2169fcc764997d131f6f3ebd2af9df1fffd06d2f8ef001b',
    sha256: 'f68522d3f1ee1bcd515e917895ce3a1d1b0f4c8574f3542ba2fdf619d822a66a',
    size: 377126408,
  },
  {
    version: '1.0.0-rc.48.2-legacy',
    payload: '59603f72e8927da5ae7e3267d60fffdc08aa0317ea683ee0b6303e222ac2cd62',
    sha256: 'a04a1852405761a7302ea15dace1fa0f7c0800313faf550e865e075c23322efa',
    size: 377125392,
  },
  {
    version: '1.0.0-rc.48.1-legacy',
    payload: 'c0183da2aaf96f05c749de8031db30176381e658cb617147e1f1e313f929cddb',
    sha256: '7b4b113299d4cf9c70ac7aad60fbd935dc1a43581e6c136fc1fc90798d372252',
    size: 377120272,
  },
  {
    version: '1.0.0-rc.48-legacy',
    payload: '2a2f85536a8358eb84c738560a0d3d9e2a9d5ea554ae6d926aca50a6d97539f1',
    sha256: '54f66a6c1f25dfe5f8fd0645a29dfafddee400f73a3d6febda55a30b2336a99c',
    size: 377080840,
  },
  {
    version: '1.0.0-rc.47-legacy',
    payload: '22c460dbdcb0cace249526467f19a0892ab1aff0fa9accd8ddbb1b5a9c174d82',
    sha256: '55ebec30afdb4dca313e2926c5ff85471ffd2f539897f88be415c0d51c971dda',
    size: 377074192,
  },
  {
    version: '1.0.0-rc.46-legacy',
    payload: '81bf730f346e1cf8c1e0875976c46bed0250c99127a172446988b15e78f97e0c',
    sha256: '4b766276beb0bea0ea6be2fb6ebad063b03c9b236e8b1eeaa2f368cbc0e66576',
    size: 377069072,
  },
  {
    version: '1.0.0-rc.45-legacy',
    payload: '64c01822527b63f21748c199af86a60ba4bf0d06ba7e587c1741b04ef0a2feeb',
    sha256: 'cb20559eaad9ed657f2f37005a20c45d7d812be7bcd478c08745c760cc9399c3',
    size: 376953352,
  },
  {
    version: '1.0.0-rc.44-legacy',
    payload: '246efd9d137752fe1d971d88458faf0d2d33b761c10ac1975b4b1e4db96921c7',
    sha256: 'fa47f7e9b58bc98d22781af9cd8ed82d95691f15c20922a51f98a0614d8cb630',
    size: 376944656,
  },
  {
    version: '1.0.0-rc.43-legacy',
    payload: 'cf4fff159d1d22e240eb21f23ee56b4f905e986393ef960df4100c4ba6c0319e',
    sha256: '79c7e591a3e0ad605d854f52c9ec236788a7063d33f54828d3862556a2f8500f',
    size: 376941072,
  },
  {
    version: '1.0.0-rc.42-legacy',
    payload: 'f2ed0410ce19950bbd465aa78bf12093cae0df188abe223691ac14832941b8dd',
    sha256: '5d47f9c46134b102f5b38281988e20c7d22c3eac62914146d38f82d203659c5c',
    size: 376934408,
  },
  {
    version: '1.0.0-rc.41-legacy',
    payload: '096c447015ad036816735783ad96a560cbd36cad1a509839b0a964ee3c4cccf5',
    sha256: '5821c972ca5e3fdc366c5fd38c2f9e6726584ee8534b1fb0247b3faf4a882904',
    size: 376923152,
  },
  {
    version: '1.0.0-rc.40-legacy',
    payload: '9193f364d087236762fbbb2aefb0f509b7bd0a1d124457482799c714cedc393c',
    sha256: '7093d1fc98a623e97e86bb00c27a24a88367344706f39c02d5b46dda01741e51',
    size: 376923152,
  },
  {
    version: '1.0.0-rc.38-legacy',
    payload: '21a795f832e6afd08b0cfaa5067e428c9cfbe3f846490ac164acc788052aaa75',
    sha256: '88f275cd1fb8f85fec762db67384112e81960d1af143d72028274056843a60ab',
    size: 376548368,
  },
  {
    version: '1.0.0-rc.37-legacy',
    payload: 'c308e5eee5cf0f06067f2a7446e7ba2b3943d9ea37cb9e46f0a7b231a0fe1dd6',
    sha256: '49540bc894d8b37fea30f6bfbeccb8fffeb60bb914599895f11a6b9b604ca5e3',
    size: 376543752,
  },
  {
    version: '1.0.0-rc.36-legacy',
    payload: '5b4a2e462a082b25f0b760e2000c0ba72d97b4c54ccb497468e167ecc426b0b2',
    sha256: '3ae381d8ce8fdea39784db9d6f6643cb66b0b3dc4d0c36033ffc306cc12c59c8',
    size: 376512528,
  },
  {
    version: '1.0.0-rc.35-legacy',
    payload: '35f9e9da2fbcf48f7a09835dcf3d5a34a037c207fabbbec613cbf1606b88f635',
    sha256: 'da3a84a58edcb1850415ff86fb13a81a8284e5d93c71eb8024e53c5d27b2aed7',
    size: 376512008,
  },
  {
    version: '1.0.0-rc.34-legacy',
    payload: 'f4129a450fbcf9bc2ebe32317553e51de3ec2e104728889170ae12bdc0da5fc6',
    sha256: 'a3b254de7849f65810362b5c83868ae3489f6505c27fc28f51f837481f3efc3e',
    size: 376410640,
  },
  {
    version: '1.0.0-rc.33-legacy',
    payload: 'a6deed159265eac6d74b202e83045b3649bda799fe38fe2e5f0297e430d9c85a',
    sha256: '98a798d57c7b15e0747e367631cdf1e2842b331556597d40a71490e47f30ee35',
    size: 376407568,
  },
  {
    version: '1.0.0-rc.32-legacy',
    payload: '284fb46728fc0474c58b6e56c1b8df49cf0b443bec5015627dbd1d6208b9ad91',
    sha256: '1f7f997b9d47aa2270bf0818a987da7b3dfc6bb82325ea524ea8323ff9728af5',
    size: 376402952,
  },
  {
    version: '1.0.0-rc.31-legacy',
    payload: 'e6e7709498f093b3eeb4567d53f9916cce22226127f4cece13de2853702105a7',
    sha256: '19dc274ad204f1c8393005c1d885faacb871c10e5e5da9abec5409a5029ef221',
    size: 376370696,
  },
  {
    version: '1.0.0-rc.30-legacy',
    payload: '4c195d8a3e44c3f57d63793a1309f392660b31a0cf1883692acd00ad8e0bfd59',
    sha256: 'ffe50e1cc746eaaa13208ac1c92feb6e52df8e199eea5ef836059167334083c9',
    size: 376343568,
  },
  {
    version: '1.0.0-rc.29-legacy',
    payload: '51a7b70d5d9cb4476da98150156354df79f9f1425539c219e232a34f17643d29',
    sha256: 'cdfed58f07771eadcb5d9f2af6013004743d1c076bf8759583ed8de1c8ba85ae',
    size: 376337424,
  },
  {
    version: '1.0.0-rc.28-legacy',
    payload: '162502abb7aedcd1f733b9fc9ce424c2a4841d2fddf4593fb32093ae42da6f05',
    sha256: '87ebf0d5db344b79fafe35ebf2ba72ca5f2f274ec72b278b1ef19a966d1f9dd8',
    size: 375114248,
  },
  {
    version: '1.0.0-rc.26-legacy',
    payload: '997a54b5d18a2c4371c63b00e6962bf67c1c145143447838a1522ee5b9e28901',
    sha256: 'fff5ef6c3e3fd872c5355eb8dfd45f0f1c3fa449e1606775fa042e9b57fe07fe',
    size: 375108104,
  },
  {
    version: '1.0.0-rc.27-legacy',
    payload: 'a98e4681c0b95ca9864f585d873c2736429320ff7dc9d21282c1bfe55ae997f1',
    sha256: '0f22ae93bc8badcc83652b2dbf14217f6841d94d942a3ddb0860a9c28886e6d1',
    size: 375109136,
  },
];

export function available(release: Release) {
  return /^[a-f0-9]{64}$/.test(release.sha256) && release.expires * 1000 > Date.now();
}

// Match the filenames approved by desktop/updates/origin.cjs. The setup
// wrapper and the unattended payload share a version but never a digest.
export function installerName({ version, sha256 }: Release) {
  const match = /^(\d+\.\d+\.\d+)(?:-rc\.(\d+(?:\.\d+)?))?(-legacy)?$/.exec(version);
  if (!match) return null;
  const label = match[2] ? 'RC' + match[2] : 'v' + match[1];
  const setup = autoSetups.some((s) => s.version === version && s.sha256 === sha256);
  const edition = match[3]
    ? 'Legacy-' + (setup ? 'AutoSetup' : 'Update') + '-Windows7-SP1'
    : 'Standard-Windows10-11';
  return 'HotelQR-POS-' + label + '-' + edition + '-x64.exe';
}

export function windowsInstallers(releases: Release[]) {
  const valid = releases.filter(available);
  const standard = valid.find((r) => !r.version.endsWith('-legacy'));
  const legacy = valid.find((r) => r.version.endsWith('-legacy'));
  const cards = [];
  if (standard) {
    cards.push({
      ...standard,
      title: 'Standard',
      os: 'Windows 11 or Windows 10 · x64',
      description:
        'Choose Windows 11 for new tills. Use Windows 10 only if it still receives security updates. The PC must trust the hotel publisher.',
    });
  }
  if (legacy) {
    const bundled = autoSetups.find(
      (setup) => legacy.version === setup.version && legacy.sha256 === setup.payload,
    );
    cards.push({
      ...legacy,
      title: bundled ? 'Legacy Auto Setup' : 'Legacy',
      os: 'Windows 7 SP1 · x64 only',
      sha256: bundled?.sha256 ?? legacy.sha256,
      size: bundled?.size ?? legacy.size,
      description: bundled
        ? 'Installs missing prerequisites and POS. Allow 5 GB free. After each restart, sign back in as administrator to continue.'
        : 'For prepared PCs with SHA-2 support, .NET Framework 4.8, PowerShell 5.1 and trusted hotel certificates already installed.',
    });
  }
  return cards;
}
